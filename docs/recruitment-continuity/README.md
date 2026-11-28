# Four-season recruitment continuity holdout — January–April 2027

**Mechanics and accepted-evidence integration passed. Ordinary recruitment model did not pass the sustained movement test.** No official roster, fixture, result, registration, coefficient of the game engine or production deployment changed.

## Fixed study

Starting point: archived moderate December–January candidate (16 changes out of 630), derived from the actual copied founding population and provisionally simulated December season. Simulate January, February, March and April 2027 sequentially through May registration; seed and approved template fixed before simulation. Monthly first Tuesday January 5, February 2, March 2, April 6. Actual historical weather selected by original policy; each season carries prior standings, roster IDs, coaches, development, quarterly entrant lifecycle, streak evidence and availability forward. No January–May coaching changes were modeled, including at the potential May moratorium expiration. New rehearsal disciplinary cases receive explicitly recorded zero additional match bans as in December, not an official tariff. Four seasons are an engineering holdout, not an annual forecast or official result.

204 slots, 201 accepted (50, 50, 51, 50); three conditional championship deciders not needed. The v2 source remains pinned. All matches audited; first match of each month independently reproduced; transitions deterministically replayed. Independent Python audit reconciled match stats, accepted journal, standings, all player/coach membership, claim rotation and conditional releases, 630 roster positions and actual minutes. No need to invent match performance.

Initial harness initialization failed before retaining results (constant reassignment). Next run retained 51 January slots before a date formatting bug; the corrected run reused all 51 immutable receipts (no replacement seeds, no changed match inputs or results). Previous manifests/statuses retained. Sensitivity first verification encountered signed-zero serialization in lifecycle attrition receipts, resolved by comparing canonical JSON; no changed inputs or parameters.

## Result

| Window | Matches in outgoing regular season | New players joining rosters | Roster places changed | Monthly turnover | New entry-class players signed that window |
|---|---:|---:|---:|---:|---:|
| December–January (control starting point) | 50 | 16 | 16 | 2.54% | 3 |
| January–February | 50 | 1 | 1 | .16% | 0 |
| February–March | 50 | 0 | 0 | 0% | 0 |
| March–April | 51 | 2 | 2 | .32% | 1 |
| April–May | 50 | 0 | 0 | 0% | 0 |

3 changes across 2,520 follow-on roster positions (0.119% per window), compared with 13–22 changes per window (2–3.5%) as a nonbinding calibration target. 611/630 of the original December players were still with their original clubs at May registration (97.0%). No direct exchanges and no top-15-by-minutes departures across the follow-on sample. No retirements, four unsigned exits and four March–April new entrants; active population 900 and all 18 rosters always 35. Same coaches maintained.

| Outgoing club status | Club-windows | Changes | Average changes |
|---|---:|---:|---:|
| Promoted | 16 | 1 | 0.0625 |
| Relegated | 16 | 0 | 0 |
| Neither | 40 | 2 | 0.05 |
| Champion (subset of neither) | 4 | 1 | 0.25 |

Two of the three follow-on arrivals were under 23. Four of nine December/April class entrants were rostered at final checkpoint, including three December–January signings; 132 unsigned under-23s remained available at May. Mean roster age rose from 22.85 to 23.17 in four months, roughly ordinary aging; under-23 headcount fell from 338 to 282 partly because players aged across the threshold. These facts do not alone show deliberate exclusion of youth, but the rate of acquisitions was too low to confidently qualify long-term opportunities. In this youthful league, lack of retirements is expected in a short sample; ordinary monthly movement cannot rely only on replacements for retirement.

### Fixed-input sensitivity

To distinguish excessive transaction friction from incumbent protection, each of the four frozen holdout states was separately recalculated under three predetermined alternatives. These are counterfactual one-window results, not a new sequential season path.

| Window | Moderate actual path | Lower margins only | Lower continuity only | Both |
|---|---:|---:|---:|---:|
| January–February | 1 | 9 | 9 | 19 |
| February–March | 0 | 10 | 11 | 20 |
| March–April | 2 | 11 | 13 | 24 |
| April–May | 0 | 9 | 9 | 20 |
| Mean | 0.75 | 9.75 | 10.5 | 20.75 |

Lower margins = .35 free agency / .45 exchanges rather than .55/.65; lower continuity = .10 base, .25 usage, .075 placement rather than .25/.50/.15. Both reaches 3.29% per frozen window on average, with 61 of 83 arrivals under 23. All four counterfactuals still produced zero exchanges, and development/retirement/attrition outcomes remained unchanged. This is informative but not evidence that both settings sustain 3.29% when earlier changes feed future rosters and results. Do not release on this basis alone.

## Registry backend

- Shared evidence estimator derives the same moderate recruitment transactions and rosters as December's frozen candidate using 50 accepted match results. It validates complete match/player evidence, no duplicates, roster attribution, bounded usage and action rates; reversed match input order produces identical evidence.
- Migration extracts accepted, nonvoided results from the closed predecessor, joins canonical accepted disposition, result, proposal and exact accepted journal event; checks stored proposal SHA-256. Includes compact statistics and availability with accepted evidence IDs in immutable transition input. Unrelated/voided results excluded. Rechecks source on save and registration; stale acceptance blocks registration. No evidence inventing or silent fallback for ordinary transitions.
- November–December founding uses original calculation and source. Ordinary registration has a separate disabled release flag (in addition to the existing pool release); enabling founding cannot implicitly activate unqualified ordinary recruitment. Registered receipts remain immutable. No live gates enabled.
- Isolated schema test applies 27 migrations, exercises founding and ordinary preview/save/register and stale-source rejection, tests disabled ordinary gate even after founding release; ordinary registration enabled only within disposable test DB, quarterly entrant ID mapping and history verified. Shared estimator, original season-transition regression, repository typecheck and v2 source sync passed.

## Interpretation

The model selected to fit the first ordinary window was overselective after the initial roster imperfections were corrected. Almost no market activity despite promotions, relegations and a substantial pool. Current rating-driven decisions tend toward a static local optimum; the continuous supply of a few entrants and monthly skill change does not offset continuity and transaction premiums. Budget constraints, player preferences and contracts remain deferred as agreed; do not force movement to hit quotas.

Next calibration should consider *relative divisional results* and specific positional needs, not merely overall tier placement; coach-dependent scouting, upside and roster-age needs; separate the initial market catch-up from sustained market demand through natural decision inputs rather than hard-coded quotas. Keep the ordinary gate disabled until a fresh sequential test establishes sufficient and realistic movement. Founding and gameplay introduction remain independent.

## Reproduce

Use saved December, January, moderate calibration and venue weather archives. From actual candidate repo:
```sh
node --no-maglev --experimental-transform-types experiments/match-conditions/rehearse-recruitment-seasons.mjs prepare /private/december /private/january /private/calibration /private/weather /private/new-study
node --no-maglev --experimental-transform-types experiments/match-conditions/rehearse-recruitment-seasons.mjs run /private/december /private/january /private/calibration /private/weather /private/new-study
python experiments/match-conditions/verify-recruitment-seasons.py /private/new-study /private/january /private/calibration
node --experimental-transform-types experiments/match-conditions/validate-recruitment-evidence.mjs /private/december /private/january /private/calibration
node --experimental-transform-types experiments/match-conditions/validate-transition-schema.mjs
```

Repository contains summary aggregates only. Full event ledgers remain local; review archive contains resumable transition receipts, private final journal and manifest, aggregate results, verification and reproduction code.
