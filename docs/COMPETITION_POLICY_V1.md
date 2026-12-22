# Competition availability, discipline and correction policy v1

Approved by the commissioner on November 1, 2026. This records the adopted policy for implementation and validation toward workflow 1.0. The gameplay baseline remains `0.1.0-exhibition`; feature deployment is tracked in the [1.0 roadmap](MATCH_ENGINE_1_0_ROADMAP.md).

## Fatigue and exhibitions

**V1 baseline.** Fatigue remains within-match. The original exhibition injury reset is superseded for v3 by the decision below. Exhibitions neither enforce nor serve competitive suspensions, and their results remain separate from official competitive records.

### V3 decision · December 22, 2026 · implementation pending

An accepted in-universe exhibition counts toward the player’s injury history. Apply the same recovery calendar and eligibility checks across exhibitions, leagues and cups, regardless of the injury’s origin. Exhibition penalties apply during play and create no disciplinary carryover into other competitions.

Test simulations occur outside the league world. Whatever fixture type they simulate, discard all simulated effects. They cannot change player or competition records, availability, discipline, statistics, standings or development.

This decision supersedes the exhibition injury reset in the v1.0 roadmap and v1.1 additional provisions for future v3 implementation. Preserve historical replay behavior. See [v3 review 6A](ENGINE_V3_ROADMAP.md#6a-exhibition-player-behavior).

## Competitive injuries and availability

- Injuries carry forward into later competitive matches. The commissioner adopted `recovery-calendar-v1` on November 2, 2026: **80% uniformly 1–4 calendar days, 18% uniformly 5–10 days, and 2% uniformly 11–28 days**. A player is eligible on the recovery date; the exact mean absence is 3.74 calendar days.
- Recovery runs in calendar days and continues across monthly season boundaries.
- Players must be fully recovered to be eligible initially; partially recovered participation is outside this initial policy.
- Availability and its source evidence must be pinned for each match through a versioned adapter while retaining replay support for earlier engine versions. Public player abilities remain governed by the existing generation/development model.
- Existing rehearsal journals retain their originally pinned recovery policy and effects. New rehearsals and future official category journals use the adopted distribution. The underlying gameplay injury chance is unchanged; policy adoption does not activate a competition or choose its format.

## Suspensions

- Reserve suspensions for serious or repeated misconduct. An ordinary in-match short-handed penalty does not, by itself, establish a multi-match ban.
- Automate clearly classified offenses under an approved penalty table. Flag ambiguous incidents for commissioner review. The precise offense categories and sanction table still need implementation and validation; aggregate foul counts are not enough to infer unrecorded misconduct.
- Count eligible official matches toward service of a ban. A suspension follows its player across transfers and monthly seasons.
- Exhibitions do not enforce or reduce these bans.

### Approved interim regular-season v2 administration (November 28, 2026)

The commissioner approved the [interim disciplinary tariff](discipline-tariff/README.md): existing two- and five-playing-minute penalties; formal warning for a first three/four ordinary-foul referral, one match for an isolated serious foul or repeat warning referral; exceptional and recent previously suspended cases require commissioner review. Repeat history covers the prior six eligible rostered official matches, across seasons and teams. The more detailed offense taxonomy remains deferred to v3. This administrative policy is versioned and pinned on new official ordinary v2 competition registration after release; inaugural and earlier results remain governed by their existing manual policy. No live deployment or activation is implied.

## Corrections and finality

- Only the commissioner may authorize an accepted-result correction, for a technical or administrative error such as incorrect eligibility or an engine defect. Refereeing judgments remain final.
- Preserve the original accepted payload and its audit history. Record the reason and authority for voiding/replacing a result; any replacement simulation uses the corrected, explicitly recorded inputs and engine identity.
- Flag affected later matches for commissioner review rather than automatically replaying them.
- Require explicit reopening for a correction after the competition has closed.

## Technical aborts and restarts

The commissioner's default response to a simulation aborted for a technical reason is to restart that match. The commissioner may assess the situation as it develops and choose the appropriate handling for the circumstances.

For the normal restart path:

1. Leave the unaccepted attempt outside accepted results, team records, player statistics and any persistent availability or discipline effects. Partial scores do not become an official result.
2. Check for an already saved proposal or accepted result before restarting. A lost response after a successful write is an interrupted request, not evidence that the match needs to be played again. Recover the saved record or perform the existing exact retry instead.
3. If no completed proposal/result exists, restart from the beginning using the original pinned fixture, seed, rosters, coaching and rules. Do not select another seed merely to obtain a different sporting outcome.
4. If the technical cause requires changed inputs or a different engine version, record that change and its reason under the commissioner correction process. Preserve earlier attempts and accepted records as applicable.
5. A repeated deterministic failure needs diagnosis and commissioner assessment; do not silently relax safeguards or fabricate a winner.

The existing engine guard already throws without returning a result when a safety limit is exceeded. The proposal/acceptance boundary only persists a completed proposal and counts it once after acceptance. Persistent attempt/error history and the full correction/availability APIs remain implementation work.

## Forfeits and sporting abandonment

Formal forfeits and other administrative abandonment outcomes remain deferred unless needed. A technical failure does not automatically produce a forfeit, an awarded score or invented player statistics. Any exceptional administrative disposition is assessed by the commissioner and requires an explicit policy and audited record.

## Remaining validation

- Completed: technical abort/interrupted request regression checks preserve unplayed records and recover saved records without duplication.
- Completed: [versioned cross-runtime replay comparison](REPLAY_PORTABILITY_V1.md), retaining exact match facts and explicitly bounded lateral coordinate rounding.
- Completed: [four-team, two-round live rehearsal](FOUR_TEAM_VALIDATION_2026_11_01.md) for cumulative records, partial rounds, recovery and accepted-only briefing exports.
- The [competitive operations implementation](COMPETITIVE_OPERATIONS_CANDIDATE.md), [commissioner rehearsal transaction/UI](COMPETITIVE_REHEARSAL_INTEGRATION.md), and [official category-wide registry adapter](OFFICIAL_REGISTRY_READINESS.md) are deployed and validated. The recovery distribution above is adopted. The approved interim v2 tariff is separately release-gated; a more detailed named-offense table remains deferred to v3.
- Continue to defer the inaugural tournament format until the rest of the engine is ready.

## Restart/retry regression evidence

The expanded isolated database/service harness now passes 103 checks locally and 110 checks against PostgreSQL in CI. The technical-abort additions run the actual backend service against the migration and confirm:

- Two attempts at the same safety-limited fixture both abort without a proposal, accepted result, changed revision or team-record contribution; the pinned input remains unchanged.
- A simulated outage before proposal storage leaves the fixture unplayed. Restarting the original input/seed reproduces the same serialized result.
- A lost reply after proposal storage recovers the existing proposal instead of creating another match.
- A lost reply after acceptance recovers the accepted result using the original revision, with exactly one result and one acceptance audit event.

The baseline source/default guard passes unchanged. CI runs these same checks against disposable PostgreSQL and adds the existing independent-session contention tests. These checks validate the current abort/retry boundary; competitive availability persistence, failure-attempt history and the full correction API remain implementation work.
