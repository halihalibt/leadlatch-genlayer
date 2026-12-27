# LeadLatch

Two fans can agree on the final score and still dispute which goal decided a game. LeadLatch locks the meaning before a second wallet challenges the scorer. The contract reconstructs the timeline, checks individual scoring totals, and fetches both records again before awarding a claim.

![Hockey review room](preview.png)

## Try the two decisions

Open [case 1](https://halihalibt.github.io/leadlatch-genlayer/?id=1) and [case 2](https://halihalibt.github.io/leadlatch-genlayer/?id=2). Both use game 2023030413, the same two player IDs and the same verified 4–3 result.

| Locked rule | Decisive event | Scorer |
| --- | --- | --- |
| Lasting lead | The goal after the last tie, 2–1 at P2 09:12 | Vladimir Tarasenko · 8475765 |
| Winning margin | The fourth goal, one above the opponent’s final three, at P2 15:31 | Aleksander Barkov · 8477493 |

Select a dot in the sequence to inspect its period, game clock, score and player. Only IDs are used on-chain. Names are local labels for the featured games. Unknown IDs remain visible as numbers.

## File and challenge

- A fan calls `file(game, rule, player)` with an NHL game ID, either `held` or `margin`, and a seven-digit player ID. Each address may open one case per game and rule. The final score and event order cannot be supplied by a claimant.
- Another wallet calls `dispute(number, player)` with a different player. Each validator fetches the official [scoring sequence](https://api-web.nhle.com/v1/gamecenter/2023030413/landing) and [box score](https://api-web.nhle.com/v1/gamecenter/2023030413/boxscore). A verified decision is RULED. A discrepancy places the case on HOLD without a winner.
- Anyone can call `ratify(number, revision)`. All validators reread the records. Changed evidence appends a new version and requires another review. An unchanged verified version closes as AWARDED or NEITHER. A stale revision cannot close a case.

## What must agree

Both records must match the game ID and pass game-type and final-state eligibility checks. The date, teams, score, chronological goal sequence and every skater’s positive scoring total must reconcile. The sequence must advance by exactly one goal each time. The box-score check catches scorer changes even when the final score is identical. Validators fetch in reverse order from the leader. Roster order, media assets, presentation labels and unrelated stats have no effect. A broken or unavailable feed aborts the call. No participant or site operator can override the official evidence.

Both endpoints belong to the NHL and can share an upstream error. The contract handles regular-season and playoff games without shootouts, up to 32 goals. A goalie goal missing from the skater table conservatively causes a hold. The revision cap is eight observations. Completed decisions are historical snapshots. Only challenges on eligible games can progress. There are no stakes or financial rewards. This project is independent of the NHL.

Tests exhaust all non-tied scoring sequences of one through eight goals, plus source disagreement, corrected versions, malformed evidence, rejected self-challenges and repeat settlement.

## Reproduce and verify

[Stable Studionet deployment](https://explorer-studio.genlayer.com/address/0x6c42B22Da7054c1B6645C075a87c1CC766496Df4) on chain 61999 · `0x6c42B22Da7054c1B6645C075a87c1CC766496Df4`.

Use Python 3.12 and Node 24. From the repository root run

```sh
npm ci --ignore-scripts
npm test
npm run verify
npm run build
npm run preview
```

The Python tests simulate the host offline. The read-only verifier needs Studionet access. It compares deployed source bytes, decodes each call and checks senders, execution success, at least three agreeing votes and the latest finalized state of each recorded example against [evidence.json](evidence.json). There are 10 verified transactions including deployment and 2 browser calls in the supplemental `browser` section. Intermediate snapshots record observations during execution. Use `inspect(number)` to read current state as a JSON string.

`npm run exercise` creates a **new test deployment** using temporary accounts and the test faucet. Each [example](examples.json) lists the actor index, method, arguments and record number. The runner writes a separate `session.json` and refuses to overwrite it. It never stores signing keys. A new run depends on network availability and validator agreement. The separate browser exercise is not replayed by this command.

For new records, connect a funded Studionet wallet or choose a temporary test session. Use distinct browser profiles for different signers. Refreshing loses the temporary signing key. Pending hashes persist locally so you can resume tracking without sending again. Wait for final execution success. A saved snapshot is labeled when live reads fail.
