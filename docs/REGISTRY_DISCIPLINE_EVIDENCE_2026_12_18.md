# Registry discipline evidence — December 18, 2026

Status: maintenance-window candidate; production unchanged.

## Scope

The existing Commissioner Inbox discipline referral still opens its scoped incident review. Pending incidents now display a read-only explanation from the accepted match proposal: match and date, recorded offender and fouled player (including their match-time clubs), quarter and cumulative playing clock, running score at the foul, offender-relative field location, seriousness, assessed short-handed duration, and direct-scoring entitlement. The ball carrier is identified only when the preceding recorded event establishes that context. All linked foul events are shown, including ordinary fouls in a repeated-foul or combined referral. Existing tariff recommendation, prior-warning/suspension counts, decision reason, lengths and authorization gates remain unchanged.

Specific offense, intent, injury causation and actual service of an assessed penalty are not inferred. Missing or inconsistent evidence is marked unavailable; the existing referral and manual decision path remain available. Voided, superseded, proposed and unlinked fixtures are not used.

The discipline workspace reads the already authorized official-proposal (or rehearsal-proposal) action. It checks that the completed proposal matches the accepted fixture, team IDs and final score, and that exactly the recorded case event IDs belong to the offender. The existing backend verifies proposal integrity and stream scope. Each accepted source is read at most once per mounted selected workspace (successful projection shared by all cases; failures can be retried). Only the small foul projection is kept in memory; no new database storage, migration, Edge API, engine, simulation rerun, journal changes, or public/viewer evidence fetch. This deliberately avoids a new backend release. A review does retrieve the existing full proposal payload once per involved fixture; do not include it in routine Inbox polling.

## Qualification (isolated, no hosted writes)

- `npm run typecheck` and synthetic-configuration `npm run build:registry`: passed.
- `node --experimental-transform-types scripts/validate-discipline-evidence.mjs`: passed (score reconstruction, multiple fouls, both field directions, timed/untimed assessments, missing values, rejected source mismatches and duplicate event IDs, immutable source, shared read and retry).
- `npm run verify:match-baseline` and `npm run validate:edge-mirror`: passed.
- `scripts/validate-registry-browser.mjs` on local Chromium with intercepted synthetic API: passed at 320, 390, 768 and 1440 px. Commissioner cases tested on 390 and 1440, including Inbox action navigation, two linked cases, a synthetic temporary read failure and successful shared retry, field/score/clock/penalty display, unchanged reason gate, no overflow, and no viewer evidence read. No disciplinary action submitted. The browser was Chromium 131 via an available local binary; standard GitHub qualification uses its own runner.
- General production CI remains a release gate; candidate is qualified locally only until those checks complete.

## Next maintenance window

1. Review the PR and current main for any separately pending Registry work; resolve conflicts and rerun checks if the baseline moves.
2. After maintenance-window authorization, merge the qualified candidate into main and allow the existing GitHub Pages workflow to publish the Registry. No database migration or backend deployment is required for this candidate.
3. Verify the Pages workflow's actual deployed revision, confirm Inbox and existing discipline-review navigation in the signed-in commissioner workspace, and check that an available accepted incident renders correctly. If no pending case is available, do not create a live test foul; record that live case verification is deferred.
4. Do not submit a suspension or change a match as part of deployment verification. If verification fails, revert the UI-only merge and republish the previous qualified Registry version. Existing suspension workflow and original accepted records remain authoritative.
