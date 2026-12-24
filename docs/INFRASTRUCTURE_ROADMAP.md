# Infrastructure roadmap

[Architecture](ARCHITECTURE.md) · [Match Engine](ENGINE_V3_ROADMAP.md) · [Universe Engine](UNIVERSE_ENGINE_ROADMAP.md)

**Adopted December 23, 2026.** Infrastructure supports both engines. Its release history covers compute, scheduling, data access, storage, monitoring and recovery. Sporting rules and player behavior remain with their respective engines.

## Work sequence

| Priority | Next deliverable | Decision |
| --- | --- | --- |
| [0. Verified checkpoints](#verified-checkpoints) | Compare restored state and outcomes with full journal replay | Qualify before increasing match volume. Run in parallel with Match Engine reviews 1 and 2. |
| [Recovery](#backup-and-recovery) | Verify a recoverable off-device backup and restoration | Record recovery evidence before relying on the new process. |
| [Capacity](#capacity-and-cost) | Phase 2 readiness review on January 4, 2027 | Evaluate measured load, growth and cost before selecting an architecture. |
| [Storage](#storage-and-history) | Test recent and archived record access | Preserve authoritative evidence, availability and historical replay. |
| [Migration](#migration-and-release) | Rehearse migration, failure and rollback | Decide separately after the January season. March is preferred if qualified. |

## Verified checkpoints

The Commissioner prioritized this on December 22. The runner incident demonstrated the cost of repeated competition-wide reads. [PR #31](https://github.com/Golfhaus/CenturyLeague/pull/31) reduced the read payload by approximately 83%, but still verifies the complete operations journal for each read. Checkpoint adoption remains pending.

- Maintain a versioned, verified checkpoint of current competitive state, bound to its journal revision and integrity hash. Apply only subsequent journal entries during normal processing. Keep the entire authoritative journal and retained match evidence available for audit and recovery.
- Preserve eligibility, injuries, suspensions, streaks, unresolved reviews, accepted results, and correction/replacement semantics across competitions and monthly seasons. Never change sporting rules, pinned inputs or recorded outcomes to improve performance.
- Compare exact state and outcomes against full-history replay. Cover historical corrections, supersessions, lost or duplicate acknowledgments, concurrent acceptance, corrupt or stale checkpoints and season transitions.
- Reject an unverifiable checkpoint. Demonstrate recovery from the complete journal and retain that verified fallback. Compare processing time, database reads, transfer volume, CPU, storage and cost as history grows.

This is a performance and recovery mechanism. The [monthly player assessment](POPULATION_CALENDAR_DEVELOPMENT.md) remains a separate sporting event owned by the Universe Engine.

## Backup and recovery

Continue encrypted backups, independent key custody and off-device retention. Verify the destination copy, then restore it in isolation. Compare records, counts and accepted result history. Test interrupted transfers, missing media and recovery without a working primary machine. Verify the restored environment cannot dispatch live fixtures or notifications.

Record the restore date, source revision, scope, elapsed recovery time, last recoverable result and any remaining gaps. Distinguish a data-only restore from full service recovery. Keep credentials, private evidence and recovery material out of the repository.

## Capacity and cost

The target is **16–20 matches per day within $5 per month**. It remains unproven. Use post-matchday measurements and weekly reporting to compare against the December baseline. Include dispatch-to-acceptance time, queue delay, retries, CPU, payload bytes, storage growth, remaining capacity before the 70% warning and projected monthly cost.

1. Replay representative histories at increasing lengths. Compare existing reads with checkpoint reads using the same fixtures and inputs.
2. Test concurrent starts, weather preparation, delayed reviews and safe retries alongside population and roster work. Check that one blocked competition leaves unrelated work available.
3. Test peak days as well as totals. Through Division VII the example league has up to 87 slots per month. Adding a comparable 18-club women's regular season yields 138 before cups and exhibitions. Include the proposed 14-tie cup opening round in burst testing.
4. Verify accepted results and exactly-once effects after interruptions. Report sample size, failure rate, worst observed delays and cost assumptions. Defer increased volume if evidence falls short.

## Storage and history

Prioritize live fixture execution. Keep active eligibility, recent results and frequently requested statistics readily available. Evaluate lower-cost archival storage for older evidence and expensive historical queries. Preserve stable player identities and the ability to retrieve and verify a historical fixture, including superseded evidence.

Use [official result references](../supabase/maintenance/official-results/README.md) and the [weekly weather fallback](venues/weekly-weather-fallback.md) as existing examples. Measure the effect of each change separately. Test missing references and archive restoration before removing redundant data. Universe Engine policy controls when fallback weather applies.

## Migration and release

**Standing reservation.** Exclude the [first-of-month development window](POPULATION_CALENDAR_DEVELOPMENT.md#first-of-month-maintenance) when booking and executing releases. The Universe Engine retains 00:00–03:00 Eastern on the first, including the normal 01:00 deployment start. A routine release that would fall on the first must wait for the next eligible window, no earlier than 01:00 on the second.

January is for review and prototypes. February is a proposed window for load, migration and recovery rehearsals. The preferred migration opportunity is the extended March break, subject to actual fixtures, movement, the first-of-month reservation, verified recovery and the cost target. No migration is authorized by this plan.

For changes subject to maintenance windows, record the candidate revision, compatible engine versions, benchmark results, remaining risks and rollback evidence. Check the approved maintenance window, current backups, runner activity and release conflicts before deployment. Verify service health and unchanged sporting state afterward. Track operational approval separately from engine version changes.

### Registry appearance changes

**Standing Commissioner decision · December 24, 2026.** Approved changes to the Registry’s appearance may ship outside scheduled maintenance windows as soon as validation passes. Examples include table layout, spacing, typography, colors, responsive wrapping and presentation markup. This decision applies to the Registry independently of either engine.

- Review the entire production diff. The same users must be able to see the same records, take the same actions and get the same results. Data access, stored values, API requests, permissions, validation, workflow behavior and engine logic must stay unchanged. Tests using isolated fixtures may accompany the change.
- If a release includes functional changes, separate the visual changes or use the normal maintenance process for the whole release. A change confined to frontend files can still change behavior.
- Check the build and affected screens on desktop and mobile. Confirm that no other release will be overwritten, keep the previous frontend available for rollback and verify the published build. Preserve this layout when integrating pending releases.
- This changes ordinary release timing. Respect explicit freezes and the first-of-month player development reservation unless the Commissioner grants a specific exception.

**First application.** The Commissioner expressly approved [PR #36](https://github.com/Golfhaus/CenturyLeague/pull/36) during the December rehearsal freeze. [Browser validation](https://github.com/Golfhaus/CenturyLeague/actions/runs/51640360134) passed and the [Registry deployment](https://github.com/Golfhaus/CenturyLeague/actions/runs/51642412916) published `ea8aa7d` on December 24. The live sign-in page loaded the expected stylesheet. The December 30 booking was retired.

**December 28 integration.** The approved daily movement candidate `45e9d147` also edits `MovementHistory.tsx`. Preserve the date and club cell classes when applying the daily round display. [Combined browser validation](https://github.com/Golfhaus/CenturyLeague/actions/runs/51640522112) tested that file at `f38def9a3ba6fa686cc36ce9fbb2df02fa2cd1e1`. Use it for comparison only. Retain the approved movement package, its release conditions and the actual current Registry as the rollback baseline.
