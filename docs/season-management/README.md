# Regular-season competition management — stage 1

Status: additive format-management implementation, qualified in isolated tests; not deployed or activated. The inaugural event, v2 coefficients and frozen engine source remain unchanged. The official runnable competition, actual December rosters and category history/availability snapshot, production weather storage, scheduled worker integration and full December rehearsal remain separate release steps.

## Versioned competition policy

`century-league-v1.json` records the commissioner-approved format: four four-club home-and-away double round robins; a two-club best-of-three championship (current champion hosts Games 1 and 3, challenger hosts Game 2); 2 credits per win, 1 for each two-game sweep, 1 for each match holding the opponent to 59 or fewer. Ordered criteria: credits, wins, overall point difference, recursive head-to-head wins and head-to-head difference. Unresolved active movement boundaries require a recorded public draw; no extra matches. Shared non-boundary ranks remain shared. Winner stays in Championship and loser drops to I; I–III promote first and relegate last; IV promotes first only. All eight moves occur together and preserve group sizes. No change to the approved policy source or master rulebook is implied.

`season-format.ts` supports independently versioned round-robin (single or double, even or odd group sizes) and best-of-N series stages, configurable weights, criterion sequences, hosting order and balanced movement edges. Policy IDs do not assume all competitions use Century League credits. A tested alternative has a three-club single-round-robin group and a separate best-of-five series. This is not a universal cup bracket implementation: dynamic knockout feeders, neutral venues, cross-stage qualification, other results/scoring systems and promotion rules need policy extensions rather than altering this v1 implementation. The existing inaugural bracket remains separate.

A plan pins distinct competition lineage (`leagueKey`), player-pool scope (`playerPoolKey`), category, month, policy version, memberships, dated kickoff windows, deterministic slot IDs/seeds, versioned host venue snapshots and proposed v2 engine source. Separate league keys can share a pool or a month without collision. The pool key is a logical scope: the existing Registry only enforces canonical team UUID/category, not arbitrary player-universe membership; complete custom pool and merger management still needs its own upstream backend. The engine target is marked non-activated and does not select a deployed engine. Independent policy versions are stored by immutable ID/version. New policies can be added by a backend registration/migration after validation; a generic calendar and explicit membership input is available for non-Century policies.

## Automatic calendars for other division counts

The three-week planner accepts a two-club Championship and one or more four-club double round robins. For D divisions below the Championship it reserves 12 × D + 3 slots. Only the third Championship game is conditional. A format through Division VI reserves 75 slots, and one through Division VII reserves 87.

The workbook remains the source of pairings and Eastern kickoff times. Championship and Divisions One through Four retain their original rows and fixture codes. Additional divisions reuse the four division patterns in sequence, following the versioned policy's stage order. Their fixture codes include the stage ID. Simultaneous starts across divisions are allowed. Every club must play each opponent home and away in different weeks and have at least 60 elapsed hours between starts. Formats that need different round structures can use explicit windows.

Run `node --no-maglev --experimental-transform-types experiments/match-conditions/validate-season-format.mjs` to check the founding schedules and synthetic smaller and larger formats. The tests also generate the next calendar after promotion and relegation. The planner does not enroll clubs or authorize a format. Expansion still requires approved membership, venues, roster registration and runner qualification before activation.

## Draft December calendar

`december-calendar-draft.json` now follows the original repeatable monthly schedule in the October 14, 2026 **Century League Divisions** discussion, not the separate six-single-date laboratory rehearsal. The exact 51 fixture slots were recovered from `century_league_monthly_schedule.xlsx` (SHA-256 `73adc5919ae4fb9b18c9cdd0a65ed75f68b4f58d93b1f1028ffae3a37fafa058`) and encoded in `season-calendar-v1.json` as an independent versioned calendar policy. Membership is mapped to historical labels A/B (championship), C/D/G/H (I), E/F/O/P (II), I/J/M/N (III), K/L/Q/R (IV), preserving the original matchups and prestige progression. Champion is explicitly first regardless of inaugural bracket position.

Each of three weeks has two lower-division matchdays spread over Tuesday/Wednesday and Friday/Saturday/Sunday. All times Eastern:

| Day | Time | Lower-division matches |
| --- | --- | ---: |
| Tuesday | 19:00 | 4 |
| Wednesday | 19:00 | 4 |
| Friday | 19:00 | 1 |
| Saturday | 14:00 | 3 |
| Saturday | 19:00 | 3 |
| Sunday | 14:00 | 1 |

Championship follows Sunday 18:00, third week conditional. No Wednesday-to-immediate-Friday, or Sunday-to-immediate-Tuesday, turnaround; repeat opponents in different weeks, each once at home and away. The original template prioritizes Friday/Sunday prestige and builds toward Week 3's C–D, E–F, I–J, K–L pairings. The previous additional no-three-home/away-run property was not part of the original schedule; the workbook is retained exactly rather than reordering fixtures to force it. The system resolves actual UTC timestamps from local Eastern time, including DST. Other formats keep independent explicit round windows.

December's opening Tuesday is Dec 8; weeks Dec 8–13, 15–20, 22–27 fit the reserved window. This retains Friday Dec 25 at 19:00 as the normal Week 3 slot (no holiday exception assumed); flag for commissioner review before official scheduling. There are 51 reserved slots (48 lower-division games, 2 guaranteed championship games, 1 conditional), 50–51 actual matches. Actual membership must come from the completed, closed inaugural. No date-triggered engine switching.

## Registry workflow

`20261126173000_season_management_v1.sql` adds immutable format, prospective plan and finalization records. The commissioner-authenticated `season-*` service handles preview, save, list, detail, and finalization; no browser writes to these records or submits sporting score vectors. The Registry's Match Center → Official competition → Regular-season competition management displays dates, venues, provisional tables, series progression, draw evidence and movements. A saved plan remains a prospective immutable draft, not a `public.seasons` row or executable competition; review the opening Tuesday and generated calendar before saving. Versioned replacement of an already saved unactivated draft remains future UI work. Opening sources: closed inaugural result allocation, a prior finalized movement record (immediate next month, same lineage/pool), or explicit canonical groups for other registered policies. Repeated identical registration is safe. The DB rechecks the opening source and pinned, dated venue assignments before saving. The actual inaugural has not been closed as part of this work; no season draft was registered in production.

Standings read only official dispositions with accepted, non-voided results actually linked to planned root slots, including correction/replacement chains. An unmapped accepted result or multiple active results for one slot is rejected. A future official competition must share the prospective plan ID, season month/category, exact versioned format binding and candidate engine source before this projection will accept its results. Pending proposals and exhibitions are excluded. Preview standings are provisional and never create divisional movement. Once the actual official competition is closed and all required results are present, the server recomputes all standings, including any recorded boundary draws, and atomically stores one immutable movement decision under the category journal lock and exact current result snapshot. The next season consumes that membership, not mutable team records. A correction after finalization is flagged rather than rewriting historical finalization, and blocks new-season opening from the stale source pending commissioner review. The format stage does not itself materialize official fixtures or apply a roster/development transition. Those remain release integration work.

## Verification

- Pure format checks: exact IDs/retry, 51 recovered workbook slots, weekly counts, Eastern/DST conversion, 16 home/away-balanced club schedules, forbidden rest-turnaround checks, different-week rematches, Week 3 prestige matches, both championship paths, maximum 21 credits, recursive mini-table resolution, shared non-boundary ranks, four simultaneous boundary-draw cases, no extra games, all eight movements, distinct alternative policy.
- Isolated PGlite tests using a controlled projection of the existing official schema: real management RPCs with 30 checks, including commissioner access, closed predecessor requirement, no preview writes, dated venue pins, 50 accepted active results, void/replacement, proposal exclusion, complete-only finalization, idempotence, immutable final record and changed-result snapshot detection. This is not an end-to-end official v2 run.
- Separate additive-schema smoke applies all relevant earlier actual migrations before new venue and season migrations, with zero competition writes. Registry build/typecheck and frozen engine qualification are separate checks.

Commands:

```sh
node --experimental-transform-types experiments/match-conditions/validate-season-format.mjs
node --experimental-transform-types experiments/match-conditions/validate-season-registry.mjs
node experiments/match-conditions/validate-season-schema.mjs
node --no-maglev experiments/match-conditions/validate.mjs
npm run build:registry
```
