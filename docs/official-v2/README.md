# Official v2 integration candidate — November 27, 2026

This is a branch-only engineering integration of the commissioner-approved match conditions policy. It does not deploy a function, create a live season or modify the inaugural tournament or its scheduler.

## Version and release isolation

- v1.0 remains `0.2.0-availability-candidate`, competitive source `c221b03cd89fb52ea13294a6686e47f9ded99a08f77b0c520fe5498657f58bc5`.
- Candidate v2.0 retains its qualified machine identity `2.0.0-lab` and exact source `951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7`. The engine is mirrored with import-path changes only from the *halftime-boundary* fork, not the earlier native v2 lab. The mirror and 64 baseline locks are checked by `scripts/sync-official-v2.mjs --check`.
- The shared official adapter dispatches simulation and replay using the fixture's source identity. Acceptance uses the original operations procedure for v1 and a mirrored operations procedure with versioned replay for v2. The journal schema, recovery rules, incident handling and original official results are unchanged. Unknown versions fail closed. No coefficients changed.
- Restored the protected original package.json byte-for-byte: the previous transition commit had added a convenience npm script to a locked file. Run its tests directly instead.

## Registry and persistence

The additive migration `20261127010000_official_v2_integration.sql` creates a separate pool-specific **disabled** v2 gate. After separate release authorization and canonical transition registration, the backend can register the exact saved 51-slot plan using its registered 35-player snapshots. It materializes 50 mandatory fixtures, retaining the third championship match as a reservation. Once two accepted results split, the third is materialized at the champion's venue; a sweep requires no third fixture. An unresolved series cannot close. All canonical fixtures use the original planned IDs, seeds, teams, dates and venue versions.

Weather is pinned separately at the pre-kickoff boundary; a late or unavailable forecast uses only eligible archive records. The database selects compatible historical candidates by local seasonal day and time, and the unchanged adapter deterministically selects one joint vector. Raw weather, source, timing, limits, pitch angle and condition evidence are immutable. A fixture's accepted-only form history is projected as of its scheduled kickoff from its pool's official journal, including the inaugural and excluding corrected/voided results as of that cutoff; scope-configured regular results count. Journal revision/head, history digest, all 70 stable-ID temperature tolerances, home crowd support and both halftime policies are retained alongside the canonical availability snapshot. The candidate refuses premature simulation or an earlier unresolved fixture for the same club. Proposal staging requires the exact registered engine and pinned input. Existing proposal/replay/acceptance and immutable audit records are retained.

A correction can replace a same-team fixture while retaining its original seed, venue, kickoff and retained weather, with a distinct condition pin and availability. Changed scheduled clubs/host require a separately approved format correction, rather than silently rewriting a schedule. If a correction changes the need for an already-materialized third series match, commissioner review is required; cancellation/reconciliation of that exceptional case is not automated.

The Registry adds release-gated official registration, series advancement and per-fixture condition displays. Displays include source, raw weather, applied approximations, form, crowd enthusiasm and bounded confidence/home contribution; permanent hidden player tolerance values are not exposed as public ratings.

## Archive preparation

The existing verified weather bundle (2021–2025, 18 venues, 90 venue-years) is imported using the preparation script:

```sh
node scripts/prepare-v2-weather-import.mjs /private/verified-bundle /private/new-weather.csv
```

It verifies the compressed checksum, envelope, year counts and venue identity using the existing archive reader. It emits 788,832 records with CSV columns venue_id,venue_version,valid_at,record. The generated 607 MB CSV is transient, not a new repository artifact. At release, an authorized backend database connection can transactionally COPY the CSV into private.official_v2_weather_archive; validate complete counts by venue and year and compare hashes/provenance before enabling the release. No production import has been performed.

## Validation

```sh
node scripts/sync-official-v2.mjs --check
node --no-maglev --experimental-transform-types experiments/match-conditions/validate-official-v2.mjs
node --no-maglev experiments/match-conditions/validate.mjs
npm run validate:official-registry
npm run validate:scheduled-runner
npm run typecheck
npm run build:registry
```

The integration qualification uses actual relevant migrations in a disposable PostgreSQL/WASM database, fixed synthetic roster and fixture IDs, a controlled predecessor/transition receipt, and synthetic historical weather for deterministic testing. The tests exercise actual registration, official proposal and replay, acceptance, retained weather, correction, both series branches, and the legacy path with v2 disabled. The controlled historical evidence is rolled back. No user league data or live official competition is mutated. This is functional engineering qualification, not new modifier calibration.

## Remaining work before release

1. Run the complete three-week December rehearsal with copied actual rosters, provisional divisions, actual archive sampling and preserved prior availability/form. Follow through the January transition.
2. Integrate regular-season scheduling: a pre-kickoff weather job, chronological match dispatch, retry/recovery and conditional championship advancement in the lease-fenced runner. The existing November runner is intentionally unchanged; its RPC allowlist does not yet admit v2 operations. Manual commissioner operation is implemented; unattended regular-season execution is not.
3. Qualify the real target runtime (including the numeric-retention issue and no-Maglev equivalent), database import/permissions and full replay in the deployment environment. Node's qualified no-Maglev test does not establish hosted Edge runtime qualification.
4. Review rulebook consolidation, release procedure and actual final inaugural placements. Obtain explicit release approval before applying migration/activation to production. Retain v1 for all inaugural matches, corrections and replays.
