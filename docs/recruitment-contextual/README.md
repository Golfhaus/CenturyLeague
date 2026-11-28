# Contextual recruitment candidate — sequential qualification

The model is an isolated recruitment candidate, not a change to official match-engine gameplay. No production writes or release-gate changes.

## Candidate policy (frozen before the run)

Lower base free-agent and exchange margins from .55/.65 to .35/.45, lower continuity base/use/placement from .25/.50/.15 to .10/.25/.075, preserve .08 disruption friction, and increase accepted-performance weight from .20 to .30. Keep v1 lifecycle, roster size, priority, window and vacancy handling unchanged.

- Relative finish within the club's own division (including tied rank midpoint), rather than absolute tier rank. Margins vary continuously by relative finish (±.10); promotion reduces margin .06 and relegation .10, preserving minimum .15. Success contributes to incumbent-only continuity. No mandatory transactions or turnover count limit.
- Three-role need from accepted playing evidence (underperformance against role peers, limited by minutes) and roster depth. Bonus capped at .30 times need and the candidate's relative role quality.
- Higher upside for players under 25 with high development potential, bounded at .60. Coach preference varies stably by coach identity. Age and ratings already reflect existing development and retirement methodology; no new retirement conditions.
- Stable coach-player scouting fit (±.15) and monthly deterministic scouting impression (±.08 for incumbent; ±.18 for external players). These are bounded modeled evaluation differences, not invented match results or actual measured coach personality scores. This can make different coaches prefer different players, with repeatability for a given window and no guaranteed improvement or transfer.
- Both coaches must approve direct exchanges. Existing transaction mechanism preserved. No new contracts, salaries, budgets, player vetoes, mandated rebuilds or live data.

## Study setup

Recompute the December–January opening window from exactly the archived provisional December close and 900 copied active players, retaining the same lifecycle seeds. Simulate January–April 2027 in sequence with the same plan IDs and calendar seeds as moderate holdout: 204 reserved slots, four three-week seasons, real historical venue weather, accepted-match performance, persistent injury/suspension journal, promotion/relegation and development carried forward. No additional simulated suspensions beyond existing rehearsal convention; coaching stays fixed even when the May moratorium could end. Results are provisional simulations and not official standings.

Independent qualification replay of December opening confirms exact contextual transactions and unchanged moderate historical roster/transaction replay. Existing season-transition generic regression, Registry schema test, typecheck and official v2 source mirror passed. All matches audited, first match of each month independently replayed; all transitions deterministically rerun. Context comes entirely from accepted matches and finalized standings; existing Registry server continues using the gated moderate preview pending decision on contextual qualification.

## Actual sequential results

All 204 scheduled slots accounted for: 203 accepted, one unnecessary championship decider. All roster registrations were isolated, 18 clubs of 35 players with coaches retained. Independent verification passed; accepted stats, standings, movement categories, priority and rosters all reconciled.

| Window | Moderate control changed | Contextual changed | Contextual turnover | Free-agent awards | Exchanges | Top-15 contributors departed | Under-23 arrivals |
|---|---:|---:|---:|---:|---:|---:|---:|
| Dec–Jan | 16 | 62 | 9.84% | 58 | 2 | 0 | 38 |
| Jan–Feb | 1 | 22 | 3.49% | 18 | 2 | 1 | 12 |
| Feb–Mar | 0 | 12 | 1.90% | 10 | 1 | 1 | 7 |
| Mar–Apr | 2 | 10 | 1.59% | 4 | 3 | 1 | 5 |
| Apr–May | 0 | 6 | .95% | 4 | 1 | 0 | 3 |

50 changes / 2,520 follow-on positions = 1.984% monthly average (near 2–3.5% nonbinding target), compared with 3 / 2,520 = .119% moderate. Equivalent annual turnover if sustained ~21.4%, but declining monthly activity is not a stable annual forecast. Including initial catch-up, 112 changes in 3,150 places = 3.56% average across five windows; 522/630 original players retained (82.86%) versus 611/630 moderate. Not equivalent to unique transaction legs. 111 distinct acquired players; one had repeat acquisitions; first window at most six changes per club, no core departures. Three core departures over four later windows. 7 direct exchanges after January versus no exchanges in moderate.

| Group (four follow-on windows) | Club-windows | Changes | Mean changes |
|---|---:|---:|---:|
| Relegated | 16 | 27 | 1.69 |
| Promoted | 16 | 2 | .13 |
| Neither | 40 | 21 | .53 |
| Champions (subset of neither) | 4 | 1 | .25 |

The intended direction of movement is visible, particularly relegation. Promotion still produces very little movement. 27 of 50 follow-on arrivals under age 23. Five of nine initial/quarterly entrants rostered by May. Mean roster age from 22.82 to 23.17; under-23 count 339 to 283, largely ordinary aging and birthdays. 131 unsigned under-23 players still available. Mean Overall change from transactions, measured on same developed ratings (isolating recruitment from development) is essentially flat (−.0082, −.0020, +.0032, +.0013). This does not measure role fit or match strength. Some scouting-driven modest churn is intended but should not be confused with measurable improvements in ability.

### Opening-window sensitivity

| Case | Opening changes | Turnover |
|---|---:|---:|
| Contextual frozen run | 62 | 9.84% |
| Disruption cost .20 | 47 | 7.46% |
| Disruption cost .35 | 41 | 6.51% |
| Margins .45/.55 | 47 | 7.46% |
| Disruption .20 + margins .45/.55 | 41 | 6.51% |

These are fixed-input one-window counterfactuals, not alternative sequential trajectories. Increasing disruption has some effect but none tested gets the initial opening into ordinary target range. It is the first recruitment opportunity after founding, so some catch-up is reasonable and no quota is recommended; nevertheless 9.84% is a material initial spike. Applying blanket stronger reluctance later may recreate stagnation.

## Readiness

Contextual recruitment is preferable to moderate for four-month realism, but it is not yet qualified for unconditional release: the opening spike and monotonic follow-on slowdown (22 → 12 → 10 → 6) are material. Avoid choosing a coefficient solely to hit a single window. Keep the ordinary registration release disabled and context isolated from existing Registry preview until decision. December v2 engine and founding transition remain unaffected. Next useful test is sustained progression of this candidate for additional months with genuine fresh player entry and development; investigate the roster-market equilibrium (few genuinely competitive unsigned arrivals, strong existing roster) and whether changing scouting/role-level evidence makes naturally useful moves, not forced turnover. If opening catch-up is unacceptable, test a prospective adaptive disruption policy across all windows and independent seeds, rather than making a mandatory cap or silently introducing first-window exceptions.

## Reproduction

Use December source, previous January and moderate calibration, and historical venue archive. Same repo and source as manifest:

```sh
node --no-maglev --experimental-transform-types experiments/match-conditions/rehearse-contextual-recruitment.mjs prepare /private/december /private/january /private/calibration /private/weather /private/new-study
node --no-maglev --experimental-transform-types experiments/match-conditions/rehearse-contextual-recruitment.mjs run /private/december /private/january /private/calibration /private/weather /private/new-study
python experiments/match-conditions/verify-contextual-recruitment.py /private/new-study /private/january /private/calibration /private/december
node --experimental-transform-types experiments/match-conditions/validate-contextual-recruitment.mjs /private/december /private/january /private/calibration /private/new-study
```

Aggregate summary in repository only; private archive contains all transition receipts, compact accepted-match evidence, manifest and final journal. Full match event ledgers retained locally, not included in review archive.

## Deferred coach personality and repeat-promotion history

See [v3 coach willingness to experiment and divisional history](../COACH_EXPERIMENTATION_V3.md). A first promotion should not automatically imply a rebuild; repeated unsuccessful attempts to consolidate above the same boundary are stronger evidence. No executable profile or halftime changes are made in this note.
