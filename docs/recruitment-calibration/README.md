# Monthly recruitment continuity — benchmark and January calibration

**Candidate only.** No live registration, deployment, gameplay change or amendment to the approved movement rules. The archived original transition remains the control.

## External reference points

The comparable quantity is the share of the preceding squad no longer with its original club, or the analogous share of incoming players. These measurements are not identical:

- European football: CIES [2018 demographic report](https://football-observatory.com/IMG/pdf/mr39en.pdf) measured 32.1% new recruits in Germany and 32.9% in England over the preceding year. Its [2009–17 stability research](https://football-observatory.com/IMG/pdf/cies_football_analytics_2018.pdf) identified approximately 31.3% new players for its highest sporting-level cohort versus 42.4% for the lowest. The [stability report](https://football-observatory.com/-Newsletter_EN-?debut_articles_popup_jma=360&nb=120) also summarizes approximately 25% for big-five champions. Incoming shares include transfers, promoted youth and other movements; this is not a count of transactions.
- Australian Rules: AFL's [2025 offseason list changes](https://www.afl.com.au/news/1245422) list 140 incoming players across 18 clubs (counts in official team order: 6, 4, 9, 6, 9, 7, 10, 10, 7, 6, 8, 8, 10, 6, 10, 6, 10, 6), average 7.78 per club. As the [2025 rules](https://resources.afl.com.au/afl/document/2025/02/20/d320448e-c3ba-4a40-a872-deac15543e0a/AFL-Rules-effective-14-February-2025-Final-69-.pdf) allow up to 44 players including rookies, this is ~17.7% of maximum list capacity (~18.5% with illustrative 42 denominator), not exact roster retention. Includes draft entrants, trades and other acquisitions, so useful only as an approximate reference.
- MLB: [2025 turnover analysis](https://www.mlb.com/news/mlb-teams-with-most-roster-turnover-in-2025) measures projected batting/pitching opportunities going to players not on the previous year's team. Arithmetic mean of all 30 published club figures: 26.12%; range 10.3–42.3%. This is playing-time-weighted and projected, not headcount turnover.

For a constant independent monthly replacement probability m and annual turnover a, m = 1 - (1-a)^(1/12). This is a calendar normalization for comparison, not a forecast; repeat moves, unequal windows, drafts and contracts make the true relation nonconstant.

| Reference | Annual proxy | Equivalent monthly | 35-player club |
|---|---:|---:|---:|
| AFL capacity approximation | 17.7–18.5% | 1.6–1.7% | 0.56–0.59 |
| European big-five champions | 25% | 2.37% | 0.83 |
| MLB opportunity-weighted proxy | 26.12% | 2.49% | 0.87 |
| English/German examples | 32.1–32.9% | 3.17–3.27% | 1.11–1.14 |

Provisional Century league-wide ordinary-window target **2–3.5% (roughly 13–22 of 630)**; ~0.7–1.2 replacements per club, ~21.5–34.8% equivalent annual churn. This is a monitoring range, never a quota or limit. Individual teams may make zero or several moves. Founding no-movement transition exempt.

## Candidate implementation

Existing quality, tactics, depth and upside formula retained; add a small season performance signal and incumbent-only continuity valuation, positively related to time used when available. Strengthen retention for higher finished placement; increasing cost of already-replaced roster positions discourages repeated disruption. Direct exchanges require each coach to exceed a higher improvement margin than normal conditional free agency. Vacancies still fill without improvement margin. No transaction count limit.

Accepted-result adapter in the calibration harness checks all 50 result hashes against the frozen journal and matches them to the accepted result IDs. The signal is a transparent experimental role-peer action rate (completed passes 1, catches .5, interceptions 2, recoveries 1, tackles 2, spoils 1.5, ball-ups won 1.5, points .5, turnovers -2), compared with players of the same rating-derived best role, using at least 60 minutes to form the reference cohort. Percentile centered in [-1,1], shrunk by seconds played / (seconds played + 10800). No minutes or missing history -> neutral performance. This is a contribution proxy, not an official player rating; role normalization and sample shrinkage mitigate but do not eliminate positional and opportunity bias. Usage is time played / playing time for matches in which player eligible. The database source and production transition service still use the frozen default; connect accepted non-voided results and test canonical source staleness before activation.

## Frozen January replay

Same copied 900 players, 18 coaches, December results, dates and seed. Original result is hash-identical. No alternate seeds or development changes. All alternatives preserve every lifecycle receipt, fill rosters and preserve coaches; independently replay membership, conditional releases, paired exchanges and priority rotations; deterministic exact canonical replay.

| Model | Changes / 630 | Monthly | Signings | Exchanges | Core departures (top 15 by minutes) | Max club changes |
|---|---:|---:|---:|---:|---:|---:|
| Original | 186 | 29.52% | 48 | 75 | 52 | 22 |
| Light | 35 | 5.56% | 35 | 0 | 0 | 4 |
| Moderate | 16 | 2.54% | 16 | 0 | 0 | 3 |
| Strong | 5 | 0.79% | 5 | 0 | 0 | 2 |
| Very strong | 2 | 0.32% | 2 | 0 | 0 | 1 |

Recommend **moderate** for further qualification: .55 ordinary margin / .65 exchange margin, .25 base incumbent value + .50 usage + .15 placement, .20 capped role-peer performance signal, .08 per changed position disruption cost. 16 of 630 changed (614 retained, 97.46%); 26.56% equivalent annual rate. No exchanges met both clubs' minimum on this observed sample; a separate synthetic highly mismatched two-club tactical scenario accepted one mutually beneficial exchange, confirming function is not disabled. Seven clubs made no changes; largest change three. No top-15 players left in this case, not a prohibition. Repeat against independent future match history; especially verify that incumbent bonuses do not permanently entrench established players or suppress worthwhile exchanges. Avoid blindly aiming for one transaction per club.

## Reproduction

```sh
node --experimental-transform-types experiments/match-conditions/calibrate-recruitment.mjs /private/december/rehearsal /private/january/rehearsal /private/calibration
node --experimental-transform-types experiments/match-conditions/validate-recruitment-candidate.mjs /private/january/rehearsal/input.json
node --experimental-transform-types experiments/match-conditions/validate-season-transition.mjs
node scripts/sync-official-v2.mjs --check
```

Historical January verification with its original source hash should use the pinned original branch commit 58e83a4f22d25fdb06e66b68915a03ee2768f021. The current opt-in harness independently confirms the unmodified default calculation equals the archived control. Aggregate comparison only in repository; complete private candidate receipts separate.
