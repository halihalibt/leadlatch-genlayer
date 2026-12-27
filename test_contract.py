"""Replay recorded model facts offline. The host double does not emulate GenVM."""
import json
import sys
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from itertools import combinations, product


class Return:
    def __init__(self, result):
        self.calldata = result


def consensus(leader, validator):
    proposed = leader()
    assert validator(Return(proposed))
    assert not validator(Return("null"))
    assert not validator(ValueError())
    return proposed


host = ModuleType("genlayer")
host.gl = SimpleNamespace(
    Contract=object,
    public=SimpleNamespace(view=lambda f: f, write=lambda f: f),
    vm=SimpleNamespace(UserError=ValueError, Return=Return, run_nondet_unsafe=consensus),
    nondet=SimpleNamespace(),
    message=SimpleNamespace(sender_address=SimpleNamespace()),
)
host.TreeMap = dict
host.u32 = int
sys.modules["genlayer"] = host
import contract as c



def person(i):
    return "0x" + str(i) * 40


def sign(i):
    host.gl.message.sender_address.as_hex = person(i)


def model(answer):
    host.gl.nondet.exec_prompt = lambda *a, **k: answer



def fixtures(order="AHAAAHH"):
    header = dict(id=2023030413, gameDate="2024-06-13", gameState="OFF", gameType=3,
                  periodDescriptor={"periodType": "REG"},
                  awayTeam=dict(abbrev="FLA", score=order.count("A")),
                  homeTeam=dict(abbrev="EDM", score=order.count("H")))
    goals = []
    rosters = {k: {"forwards": [], "defense": []} for k in ["awayTeam", "homeTeam"]}
    for i, team in enumerate(order):
        side = "awayTeam" if team == "A" else "homeTeam"
        rosters[side]["forwards"].append(dict(playerId=8000000+i, goals=1))
        goals.append(dict(teamAbbrev={"default": header[side]["abbrev"]},
                          timeInPeriod=f"00:{i:02}", playerId=8000000+i,
                          awayScore=order[:i+1].count("A"), homeScore=order[:i+1].count("H")))
    periods = [{"periodDescriptor": dict(number=1, periodType="REG"), "goals": goals}]
    return dict(header, summary={"scoring": periods}), dict(header, playerByGameStats=rosters)


class Checks(unittest.TestCase):
    def setUp(self):
        self.app = c.LeadLatch()
        self.app.archive, self.app.filed = {}, {}
        sign(1)
        self.app.file(2023030413, "held", 8000004)
        self.a, self.b = fixtures()
        c.fetch = lambda url: json.dumps(self.a if url.endswith("/landing") else self.b)

    def state(self):
        return json.loads(self.app.inspect(1))

    def test_all_short_scoring_histories(self):
        for length in range(1, 9):
            for sequence in product("AH", repeat=length):
                if sequence.count("A") == sequence.count("H"):
                    continue
                result = c.decide_game(2023030413, *fixtures(sequence))
                winner = max("AH", key=sequence.count)
                leads = [sequence[:i+1].count(winner)*2 > i+1 for i in range(length)]
                self.assertEqual(result["held"], next(i for i in range(length) if all(leads[i:])))
                losing_score = length - sequence.count(winner)
                self.assertEqual(result["margin"], [i for i, s in enumerate(sequence)
                                                    if s == winner][losing_score])

    def test_award_and_replay(self):
        with self.assertRaises(ValueError):
            self.app.dispute(1, 8000002)
        sign(2)
        self.app.dispute(1, 8000002)
        self.assertEqual(self.state()["state"], "RULED")
        self.app.ratify(1, 1)
        self.assertEqual(self.state()["winner"], person(2))
        with self.assertRaises(ValueError):
            self.app.ratify(1, 1)

    def test_conflict_refresh_then_neither(self):
        sign(2)
        self.b["playerByGameStats"]["awayTeam"]["forwards"][0]["goals"] = 2
        self.app.dispute(1, 8000001)
        self.assertEqual(self.state()["state"], "HOLD")
        with self.assertRaises(ValueError):
            self.app.ratify(1, 1)
        self.a, self.b = fixtures()
        self.app.ratify(1, 1)
        self.assertEqual(self.state()["state"], "RULED")
        with self.assertRaises(ValueError):
            self.app.ratify(1, 1)
        self.app.ratify(1, 2)
        self.assertEqual(self.state()["state"], "NEITHER")

    def test_incomplete_and_shootout(self):
        self.a["summary"]["scoring"][0]["goals"].pop()
        with self.assertRaises(ValueError):
            c.decide_game(2023030413, self.a, self.b)
        self.b["periodDescriptor"]["periodType"] = "SO"
        with self.assertRaises(ValueError):
            c.summary(self.b, 2023030413)

    def test_reordered_box_and_validator_dissent(self):
        normal = c.decide_game(2023030413, self.a, self.b)
        self.b["playerByGameStats"]["awayTeam"]["forwards"].reverse()
        self.assertEqual(normal, c.decide_game(2023030413, self.a, self.b))
        other_a, other_b = fixtures("HAA")
        responses = iter([self.a, self.b, other_b, other_a])
        c.fetch = lambda url: json.dumps(next(responses))
        sign(2)
        with self.assertRaises(AssertionError):
            self.app.dispute(1, 8000002)
        self.assertEqual(self.state()["state"], "OPEN")
