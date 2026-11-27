# Season transition candidate — November 26, 2026

The adopted [season-transition policy](../LEAGUE_SEASON_TRANSITION_POLICY_2026_11_26.md) is independent of the gameplay engine and complements the [standings and promotion policy](../LEAGUE_STANDINGS_AND_PROMOTION_POLICY_2026_11_26.md).

## Implemented rehearsal workflow

- Canonical closed predecessor source, accepted last match date, finalized outgoing standings and seeded ties, existing player snapshots/profiles and club coaches. Source currently limited to the original men's pool because the physical Registry remains category-scoped.
- Exact immutable source and calculation receipt. The rehearsal itself never writes production player, coach, fixture or result data. Existing receipt is returned on repeated requests instead of recalculate or duplicate.
- Existing monthly development and retirement functions, quarterly unsigned exit model and deterministic player batch generator. November–December retains all players/coaches even if the tournament ends in early December, but advances their ratings once. Ordinary movement follows the actual final match; entry class opens before next-season eligibility.
- Daily autonomous claims, rotating contested priority, atomic conditional releases, mutually beneficial exchanges, next-day release eligibility and supplementary vacancy allocation. No roster-change cap. Every prepared roster has exactly 35 members, without filtering injured/suspended players.
- Registry season center displays the candidate's roster counts, entry class, transactions, claim dispositions and priorities. Hidden development metadata and probabilistic roll details remain in the private receipt, not the UI response.

The recruitment evaluator is a candidate implementation: 55% quality, 25% tactical fit, 12% roster fit and versatility, 8% potential, matching the founding valuation proportions. A 0.20 valuation improvement margin discourages near-neutral movement; this is not a hard limit on changes. The evaluator uses tactical slider differences; accepted-result player performance is optional and not yet wired from the official ledger. Synthetic random rosters are deliberately imperfect and can exhibit considerable turnover. Calibrate on real roster snapshots before routine activation.

The quarterly incoming class restores the active population target (roster positions + configured free-agent target); it does not forcibly remove excess players. Names are reserved globally across other active pools and retained local players. Preview generated IDs are deterministic; registration maps them to canonical IDs produced by the established generator transaction.

## Qualification

Run:

```sh
node --experimental-transform-types experiments/match-conditions/validate-season-transition.mjs
node --experimental-transform-types experiments/match-conditions/validate-transition-schema.mjs
npm run typecheck
npm run build:registry
npm run verify:match-baseline
npm run validate:edge-mirror
```

Full-size 900-player isolated scenarios cover founding, ordinary and quarterly transitions. The database test applies the actual relevant migrations with controlled closed-predecessor evidence. It does not assert the live tournament is complete or use actual production player data.

## Gated registration and remaining activation work

The separate registration migration ships disabled. Once released, it atomically rechecks the saved source, creates the next season and development-run receipt, updates current ratings and statuses, commits quarterly entrants through the established generator and maps their IDs, records retirement/attrition and chronological roster transactions, registers next-season snapshots and coach-preserving 35-player rosters, closes the prior season and advances league state. Exact retries return the original receipt. Public movement history exposes registered transactions only. Ordinary daily rounds are calculated in order in a saved rehearsal and applied together at registration, not yet scheduled as daily live jobs.

Connect the official accepted-result performance adapter and independent same-category pool membership, resolve emergency replacements through commissioner action if needed, and integrate season registration with official v2 fixture scheduling/runner. Test again using a copy of the actual league data following final tournament acceptance. Keep the live tournament pinned to its original engine. This development branch is not a deployment or engine release.
