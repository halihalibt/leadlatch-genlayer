# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
from genlayer import *
import json


def require(ok, reason):
    if not ok:
        raise gl.vm.UserError(reason)


def sender():
    return gl.message.sender_address.as_hex.lower()


def fetch(url):
    response = gl.nondet.web.get(url)
    require(getattr(response, "status_code", getattr(response, "status", 0)) == 200, "Upstream unavailable")
    return response.body.decode("utf-8")


API = "https://api-web.nhle.com/v1/gamecenter/"


def whole(n):
    return type(n) is int and n >= 0


def summary(data, game):
    require(data["id"] == game and data["gameType"] in (2, 3), "Mismatched game")
    require(data["gameState"] in ("OFF", "FINAL") and
            data["periodDescriptor"]["periodType"] in ("REG", "OT"), "Needs a final non-shootout game")
    sides = [data["awayTeam"], data["homeTeam"]]
    teams = [t["abbrev"] for t in sides]
    score = [t["score"] for t in sides]
    require(all(whole(v) for v in score) and score[0] != score[1] and sum(score) <= 32,
            "Unsupported score")
    require(len(set(teams)) == 2 and all(t.isalpha() and 2 <= len(t) <= 4 for t in teams),
            "Invalid teams")
    return [data["gameDate"], teams, score]


def timeline(data, teams, score):
    goals = []
    running = [0, 0]
    last = (0, 0)
    for period in data["summary"]["scoring"]:
        desc = period["periodDescriptor"]
        p = desc["number"]
        require(whole(p) and p >= 1 and desc["periodType"] in ("REG", "OT"), "Invalid period")
        for g in period["goals"]:
            clock = g["timeInPeriod"]
            require(len(clock) == 5 and clock[2] == ":" and clock[:2].isdigit() and
                    clock[3:].isdigit() and int(clock[3:]) < 60, "Invalid time")
            seconds = int(clock[:2]) * 60 + int(clock[3:])
            require((p, seconds) >= last and seconds <= 1200, "Time order conflict")
            last = (p, seconds)
            side = teams.index(g["teamAbbrev"]["default"])
            running[side] += 1
            pid = g["playerId"]
            require(whole(pid) and pid > 0 and running == [g["awayScore"], g["homeScore"]],
                    "Non-consecutive scoring event")
            goals.append([p, clock, side, pid, *running])
    require(running == score, "Incomplete scoring sequence")
    return goals


def skaters(data):
    totals = {}
    for side, team in enumerate(("awayTeam", "homeTeam")):
        roster = data["playerByGameStats"][team]
        for group in ("forwards", "defense"):
            for skater in roster[group]:
                count = skater["goals"]
                pid = skater["playerId"]
                require(whole(pid) and pid > 0 and whole(count) and pid not in totals, "Invalid box score")
                totals[pid] = [side, pid, count]
    return sorted(v for v in totals.values() if v[2])


def decide_game(game, landing, box):
    primary = summary(landing, game)
    check = summary(box, game)
    date, teams, score = primary
    goals = timeline(landing, teams, score)
    roster = skaters(box)
    counted = {}
    for _, _, side, player, _, _ in goals:
        key = (side, player)
        counted[key] = counted.get(key, 0) + 1
    observed = sorted([s, p, n] for (s, p), n in counted.items())
    result = {"date": date, "teams": teams, "score": score, "goals": goals,
              "box": check, "scorers": roster}
    if primary != check or observed != roster:
        return dict(result, status="CONFLICT")
    winner = int(score[1] > score[0])
    margin = score[1 - winner] + 1
    # The last tie is followed by the goal that puts the winner ahead for good.
    held = 0
    for i, goal in enumerate(goals):
        if goal[4] == goal[5]:
            held = i + 1
        if goal[2] == winner and goal[4 + winner] == margin:
            decisive = i
    return dict(result, status="VERIFIED", held=held, margin=decisive)


def observe_game(game):
    root = API + str(game)

    def leader():
        a = json.loads(fetch(root + "/landing"))
        b = json.loads(fetch(root + "/boxscore"))
        return json.dumps(decide_game(game, a, b))

    def validate(proposed):
        if not isinstance(proposed, gl.vm.Return) or type(proposed.calldata) is not str:
            return False
        try:
            # Fetch both again, in reverse order. Names, media, roster order,
            # shot labels and unrelated statistics cannot change the award.
            b = json.loads(fetch(root + "/boxscore"))
            a = json.loads(fetch(root + "/landing"))
            return json.dumps(decide_game(game, a, b)) == proposed.calldata
        except Exception:
            return False

    return json.loads(gl.vm.run_nondet_unsafe(leader, validate))


def adjudicate(case, proof):
    case["history"].append(proof)
    case.update(state="HOLD", winner="", scorer=0)
    if proof["status"] == "VERIFIED":
        pid = proof["goals"][proof[case["rule"]]][3]
        players = case["claims"]
        winner = case["parties"][players.index(pid)] if pid in players else ""
        case.update(state="RULED", winner=winner, scorer=pid)


class LeadLatch(gl.Contract):
    archive: TreeMap[str, str]
    count: u32

    def __init__(self):
        self.count = u32(0)

    @gl.public.view
    def size(self) -> int:
        return int(self.count)

    @gl.public.view
    def inspect(self, number: int) -> str:
        return self.archive.get(str(number), "")

    filed: TreeMap[str, str]

    @gl.public.write
    def file(self, game: int, rule: str, player: int) -> None:
        require(2000020001 <= game <= 2099030999 and str(game)[4:6] in ("02", "03"),
                "Invalid NHL game ID")
        require(rule in ("held", "margin") and 1000000 <= player < 10000000, "Invalid claim")
        scope = sender() + "/" + str(game) + "/" + rule
        require(scope not in self.filed, "Already filed")
        self.count = u32(int(self.count) + 1)
        key = str(self.count)
        self.filed[scope] = key
        self.archive[key] = json.dumps({"game": game, "rule": rule, "author": sender(),
            "parties": [sender()], "claims": [player], "state": "OPEN", "history": []})

    @gl.public.write
    def dispute(self, number: int, player: int) -> None:
        key = str(number)
        require(key in self.archive, "Missing claim")
        case = json.loads(self.archive[key])
        require(case["state"] == "OPEN" and sender() != case["author"], "Independent challenger only")
        require(1000000 <= player < 10000000 and player not in case["claims"], "Distinct player required")
        case["parties"].append(sender())
        case["claims"].append(player)
        adjudicate(case, observe_game(case["game"]))
        self.archive[key] = json.dumps(case)

    @gl.public.write
    def ratify(self, number: int, revision: int) -> None:
        key = str(number)
        require(key in self.archive, "Missing claim")
        case = json.loads(self.archive[key])
        require(case["state"] in ("HOLD", "RULED") and len(case["history"]) == revision,
                "Stale or closed")
        fresh = observe_game(case["game"])
        if fresh != case["history"][-1]:
            require(revision < 8, "Revision limit")
            adjudicate(case, fresh)
        else:
            require(case["state"] == "RULED", "Official records still disagree")
            case["state"] = "AWARDED" if case["winner"] else "NEITHER"
        self.archive[key] = json.dumps(case)
