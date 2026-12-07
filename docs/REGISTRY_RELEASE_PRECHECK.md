# Registry modernization — coordinated release precheck (5A)

**Status: candidate only — not approved for production.** This increment is UI/documentation only. No live database, permissions, calendar, scheduler, credentials, match records, or deployment changes. December season operation stays on the existing production release.

## 1. Release inventory and boundaries

At the 5A review on December 7, 2026, main was `129205bef1306c8febeae36c0e4e58d40e9b1488`; the 4C candidate `fe7cdfeecf13105bba7bd332e09369a49f383721` was 61 commits ahead, zero behind. Repeat that comparison at the actual gate, review any concurrent architecture/cost-efficiency changes and reconcile them in an integration branch. Do not assume Git history equals the hosted migration ledger.

The following is the ordered candidate migration inventory relative to that main head. Verify exact IDs/checksums against the target's existing migration ledger before any application. Already-applied identical migrations must not be rerun; mismatches require review, not repair by assumption. The player database catalog and population development migrations of December 6 are prerequisites already in the baseline tree.

| Migration | Dependency / purpose |
|---|---|
| 20261207010000_population_calendar_candidate.sql | Calendar schema and release gates |
| 20261207011000_population_calendar_execution.sql | Calendar execution |
| 20261207012000_calendar_transition_consumer.sql | Transition consumer |
| 20261207013000_calendar_window_and_dispatch.sql | Calendar window and dispatch |
| 20261207100000_registry_commissioner_action_notices_v1.sql | Exception notices |
| 20261207110000_registry_roles_technical_audit_v1.sql | Role catalog/backfill and audit |
| 20261207120000_registry_world_progression_v1.sql | World progression |
| 20261207130000_registry_autonomous_competitions_v1.sql | Standing policies, autonomous stages |
| 20261207140000_registry_world_qualification_reconciliation_v1.sql | Authoritative recovery reconciliation |
| 20261207150000_registry_player_profiles_v1.sql | Scoped player directory/profile |
| 20261207160000_registry_club_coach_profiles_v1.sql | Scoped club/coach records |
| 20261207170000_registry_competition_reference_v1.sql | Official sporting reference |

Deployable changed functions: `generate-players`, `manage-matches` (including calendar, autonomous stage, access and dispatch modules), and candidate `run-population-calendar`. Compare the actual deployed function versions and all shared simulation imports; retain the accepted v2 engine and current fixture runner. Confirm each function's existing authentication contract and release gates in the isolated environment. The dedicated calendar worker has gateway JWT verification disabled because it validates a separate scoped Vault bearer; that does not authorize exposing it without its own verification. No credential values belong in reports or the browser.

**Publishing hazard:** `.github/workflows/pages.yml` deploys Registry on pushes to main affecting the app/core paths and supports manual workflow dispatch. Its production build supplies the production Supabase project. Do not merge main or run that workflow for candidate browser tests; use an isolated build with explicitly non-production environment variables.

## 2. Qualification sequence (5B, not yet executed on hosted infrastructure)

1. Capture read-only production baseline: schema/migration ledger, existing role rows, release versions, active runner, accepted results, registered fixtures, current season and future jobs; retain a verified backup/recovery point via the authorized operator. Do not collect personal or secret material.
2. Use a separately authorized, isolated database and deployment with synthetic qualification records or approved sanitized data, separate accounts and credentials, no production schedules or URLs. Verify environment identity before applying anything. Apply baseline then the missing candidate migrations in order. Verify role backfill matches the intended existing access; test viewer, commissioner, technical and multi-role accounts plus unknown account. Do not grant roles as a side effect of selecting a workspace.
3. Deploy candidate Edge functions against that database only, retaining gateway/auth contracts; verify old UI/Edge compatibility at transitional boundaries as well as the new RPCs. Confirm disabled/unprovisioned calendar and autonomous release gates cannot cause work merely because migrations/functions were installed. Keep all scheduler invocations inactive until isolated fixtures are ready.
4. Exercise controlled December/January clocks using approved test policies/calendars and scoped runner release, synthetic credentials and jobs. Verify month assessment once, independent scopes continue past an exception, unresolved actions pause only dependents, season registration/certification/finalization preserves authoritative evidence, exhibition approval is the sole sporting intervention before automatic play. No invented calendar entries or changes to December live season. Test two genuine concurrent database/worker sessions, duplicate deliveries, interruption after commit, loss of response, and durable audit. Record expected and observed results.
5. Build Registry against the isolated backend. Browser acceptance: desktop and mobile (320, 390, 768 and desktop widths), keyboard, system/light/dark, login and sign-out, each role surface, Commissioner Inbox, competition tab/filter/match return, persistent competition selection across applicable sections, distinct player database selectors, independent exhibitions, directory/profile links, portrait fallbacks, error/empty states and responsive tables. Confirm viewer cannot read private technical/model evidence or invoke privileged operations. Verify no secret, raw match evidence or full player population in initial page requests. Measure request counts, transfer size and latency using browser network traces, with fresh login and representative navigation.
6. Run the existing typecheck/build and full integration/scheduled-runner, role/audit, calendar, autonomous competition and profile regression scripts. Record hosted checks and reconciliation explicitly; distinguish local simulation passes from hosted evidence. Produce a production adoption recommendation before any merge or release.

## 3. Production adoption — explicit authorization required

- Agree a quiet release window away from match preparation/processing; do not disable or reschedule the established runner merely to install the UI. Verify no in-flight conflicting operation. If no safe compatible window exists, defer adoption.
- Recheck main, exact migration ledger, documented backup, current production Edge and UI compatibility and existing queue/runner/release settings. Apply only verified missing migrations in chronological order after approval; check role backfill and existing read/write contracts before moving on.
- Deploy coordinated server functions only after schema compatibility is verified. Keep candidate autonomous policies/releases and scheduler disabled unless the owner separately approves a specific calendar, competition scope, credentials and activation. Preserve existing enabled fixture runner and immutable accepted results. Never replace existing credentials or silently enroll historical exhibitions.
- Only after the production backend is verified compatible, publish the Registry by the approved main/Pages process. Confirm the actual deployed build and authorized role/browser smoke tests. Verify today's/next match jobs and recent results unchanged; monitor notices, execution and resource usage.
- Activation of newly automatic progression is a separate controlled gate: owner-approved calendar and standing competition policy, matching release/plan, authorized Vault references, explicit first run timing and evidence. Verify the actual worker through its approved scheduling mechanism. Do not infer dates, override existing schedules or release unapproved scopes. Record the adoption and update Technical Apparatus to reflect what actually runs.

## 4. Stop and recovery criteria

Stop for target mismatch, migration drift, missing privileges, projection discrepancy, wrong schedule/fixture state, incompatible deployed Edge/UI, unauthorized role access, unexpected calendar/worker execution, or incomplete hosted qualification. Retain evidence; do not repair history by rerunning an irreversible sporting operation. Roll back UI/function release only when proven compatible with the applied schema and preserved active runner. Prefer forward fixes for additive migrations; do not drop authoritative records or restore an old database over accepted results. A database restore requires an independently reviewed recovery decision.

Local qualification cannot substitute for the hosted browser, real simultaneous sessions, hosted transport/credential qualification or owner approval. All remain open at the 5A gate.
