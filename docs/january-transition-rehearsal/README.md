# Century League — December–January transition rehearsal

**Completed and mechanically verified; recruitment behavior needs calibration before the first real movement window.** No production registration, transactions or player changes.

## Starting point

- Exact archived provisional December close: 50 accepted matches, Erie City champion and eight finalized simulated divisional moves. The archived input, summary, final journal and independent verification matched the saved December archive byte-for-byte.
- All 900 actual copied founding players after the November–December development checkpoint, 18 retained coaching profiles and 630 roster positions. The simulation uses December 28–31, with January 1 as the next season start.
- Used the existing transition calculation and production seed construction without tuning coefficients or replacing seeds; performance evidence is not yet wired into the evaluator. No new suspension decisions or historical match changes.

## Population and player movement

| Measure | Result |
|---|---:|
| Players developed | 900 |
| Average Overall development | +0.0355 |
| Players improved | 855 |
| Retirements | 0 |
| Unsigned pool exits | 5 |
| New quarterly entrants | 5 |
| New entrants signed | 3 |
| Final active population | 900 |
| Registered players | 630 |
| Unsigned players | 270 |
| Clubs with complete 35-player rosters | 18 |
| Coaches retained | 18 |
| Free-agent signings | 48 |
| Conditional releases | 48 |
| Player-for-player exchanges | 75 |
| Final roster places changed | 186 |
| Original players retained by their clubs | 444 (70.5%) |

Five unsigned players exited the pool, none retired, and five entrants restored the active population to 900. Three entrants signed with clubs and two remained unsigned. All 18 clubs have 35 eligible players at their projected first January match. The January plan observes the approved three-week cadence with January 5 as a provisional opening Tuesday; it is not an official schedule.

## Daily claims and movement

| Date | Claims | Contested signings | Uncontested signings | Releases | Exchanges |
|---|---:|---:|---:|---:|---:|
| 2026-12-28 | 129 | 16 | 1 | 17 | 75 |
| 2026-12-29 | 64 | 7 | 4 | 11 | 0 |
| 2026-12-30 | 36 | 7 | 7 | 14 | 0 |
| 2026-12-31 | 18 | 5 | 1 | 6 | 0 |

All 35 contested awards rotated the winner to the bottom of the priority list. All 13 uncontested awards preserved its order. No supplementary allocation was required. Conditional releases occurred only with an award; no same-day released player was acquired. All exchanges were reciprocal and independently scored as mutually beneficial under the current candidate.

## Club continuity

| Club | Retained /35 | Changed | Most-used 15 retained | Signings | Exchange arrivals | Overall change* |
|---|---:|---:|---:|---:|---:|---:|
| Hampden Works CC | 13 | 22 | 5 | 2 | 21 | -0.050 |
| Lynchburg Union | 14 | 21 | 7 | 2 | 20 | -0.012 |
| Lancaster Red Rose CC | 17 | 18 | 7 | 3 | 16 | -0.067 |
| Roanoke Athletic | 18 | 17 | 8 | 1 | 16 | +0.114 |
| Sporting Durham | 22 | 13 | 12 | 2 | 12 | -0.025 |
| Norfolk Maritime | 23 | 12 | 13 | 4 | 10 | -0.091 |
| Wilmington Cape CC | 23 | 12 | 13 | 4 | 9 | +0.113 |
| Anacostia United | 24 | 11 | 12 | 1 | 10 | +0.031 |
| Erie City Rovers | 25 | 10 | 13 | 3 | 9 | -0.067 |
| Dover Town CC | 26 | 9 | 12 | 5 | 5 | -0.027 |
| Frederick Forge | 27 | 8 | 14 | 2 | 6 | -0.019 |
| Manchester Borough CC | 27 | 8 | 13 | 3 | 6 | -0.037 |
| Philadelphia Northwest | 29 | 6 | 15 | 6 | 0 | -0.053 |
| Hagerstown Albion | 30 | 5 | 15 | 2 | 3 | -0.052 |
| Greensboro Crescent CC | 31 | 4 | 15 | 2 | 3 | +0.013 |
| Silver Spring Athletic | 31 | 4 | 15 | 4 | 0 | -0.040 |
| Asheville Highland | 32 | 3 | 14 | 1 | 2 | +0.017 |
| Sporting Brandywine | 32 | 3 | 15 | 1 | 2 | +0.009 |

*Mean roster Overall after recruitment minus the same club’s outgoing roster at the same developed ratings; this isolates movement from development. The mean league-wide change is −0.014 on the 1–20 scale. It does not measure tactical fit or match strength.

## Finding: direct exchanges are too eager

- 75 exchanges represented 150 reciprocal player transfers, all on the first day. Final roster changes totaled 186/630 (29.5%); this is not the same as the number of transactions, because some players moved more than once.
- Hampden Works kept 13 of 35, Lynchburg 14, Lancaster 17. Three clubs replaced more than half their rosters.
- 52 of the 270 club-specific most-used 15 December players no longer belong to their original club. Playing time is a retrospective continuity indicator, not a measure of individual quality or an input secretly added to the model.
- Independent valuation reconstruction confirms each exchange satisfied the existing +0.20 threshold for both coaches. The median gain of the less enthusiastic coach was +0.243; 73 of 75 exchanges had a weaker-side gain below +0.40, and the maximum weaker-side gain was +0.428. The model is accepting small theoretical gains at disproportionate cost to continuity.

### Recommendation

Do not change the adopted rules, add a hard roster turnover cap, or alter the v2 match engine. Before the first real movement window, build and wire the agreed accepted-result performance evidence, add a coaching continuity preference for established contributors, and test a distinct higher minimum mutual benefit for direct exchanges than for free-agent upgrades. Calibrate the candidate against the frozen baseline and fresh archived populations, retaining the original result. The ordinary January recruitment policy is not ready for routine live use on the basis of this run. The special November–December transition is unaffected because it has no movement.

## Verification

- Independent reconstruction of all 247 claims, 35 contested awards, 48 signings/releases and 75 exchange pairs; all transaction and final roster checks passed.
- Repeated calculation was identical in memory and canonical persisted JSON replay passed. The initial disk comparison detected JavaScript signed zero (−0 serializes to 0); comparison was corrected to the existing canonical JSON format. Neither calculation nor any receipt changed.
- All 900 development evaluations were retained; five pool exits and five entrant records reconciled; global active name uniqueness and player identities preserved. No club lost its coach.
- January membership equals the final simulated December promotion/relegation projection. The existing availability journal was carried forward without reset; all first-fixture eligible counts were 35.
- The local rehearsal is not a live database registration and did not exercise a genuine retirement or supplementary vacancy fill in this particular sample; those paths passed the earlier synthetic regression tests. No January matches were simulated.

## Initial and final claim priority

| Opening | Closing |
|---|---|
| Manchester Borough CC | Lynchburg Union |
| Wilmington Cape CC | Anacostia United |
| Greensboro Crescent CC | Erie City Rovers |
| Lancaster Red Rose CC | Dover Town CC |
| Dover Town CC | Roanoke Athletic |
| Silver Spring Athletic | Asheville Highland |
| Lynchburg Union | Sporting Brandywine |
| Roanoke Athletic | Wilmington Cape CC |
| Anacostia United | Greensboro Crescent CC |
| Philadelphia Northwest | Hagerstown Albion |
| Norfolk Maritime | Sporting Durham |
| Hagerstown Albion | Manchester Borough CC |
| Asheville Highland | Philadelphia Northwest |
| Sporting Brandywine | Hampden Works CC |
| Frederick Forge | Frederick Forge |
| Sporting Durham | Lancaster Red Rose CC |
| Hampden Works CC | Silver Spring Athletic |
| Erie City Rovers | Norfolk Maritime |

The opening list starts at Division IV fourth place and ends with the defending simulated champion; changes during the window reflect only contested acquisitions.

## Reproduce

Use the archived December rehearsal and this isolated transition receipt. From the exact branch source:

```sh
node --experimental-transform-types experiments/match-conditions/rehearse-january.mjs verify /private/december/rehearsal /private/january/rehearsal
python experiments/match-conditions/verify-january-transition.py /private/december/rehearsal /private/january/rehearsal
```

Raw player profiles, receipt IDs and transactions remain in the private archive; aggregate evidence only is included here. The independent verifier is tied to this exact captured scenario, not a universal expected-result test.
