# Registry increment 5B — hosted qualification preparation

As at December 7, 2026, 5A was verified on the development branch. The branch is 62 commits ahead of the observed main head, with no behind commits before adding this qualification harness.

## Production read-only inventory (not a deployment)

The CenturyLeague Supabase project reports 52 migration ledger entries and an active database on PostgreSQL 17. The last six ledger entries are:

| Hosted ledger version | Migration name |
|---|---|
| 20261206204949 | player_database_catalog_v1 |
| 20261206204952 | population_development_v1 |
| 20261206225134 | population_calendar_candidate |
| 20261206225139 | population_calendar_execution |
| 20261206225143 | calendar_transition_consumer |
| 20261206225146 | calendar_window_and_dispatch |

Important: the deployed architecture migrations' names match the candidate's first four December 7 migrations, but timestamps differ. Do not replay based on timestamp alone. Reconcile exact SQL/definitions before applying the remaining eight Registry-specific candidate migrations; a matching name is not proof of equivalence. The existing calendar Edge worker is already deployed from the independent architecture work. Treat it as a production dependency, not a new installation. No scheduler invocation or setting has been changed here.

Observed active function versions: manage-matches 14 (gateway JWT verification on); generate-players 6 (off, its own verification); run-population-calendar 1; run-regular-season 2; run-official-fixture 2; dispatch-commissioner-push 2; century-v2-qualification-20261128 8. No credentials, live records or data mutations were requested or performed.

## Disposable CI qualification

The new branch-only workflow `.github/workflows/registry-qualification.yml` defines independent PostgreSQL 17 containers for the integrated lifecycle and scheduled runner, never pointing at production. The browser job builds the actual Registry with a deliberately non-resolving fixture domain, runs Chromium at four viewport/theme/role combinations, intercepts all external requests, and tests navigation, selected competition/match, independent player database, role-specific controls, mobile More, and error/overflow checks. Mock session and payloads test UI only; they do not establish real hosted Auth, authorization, Edge or resource latency.

Committed to the development branch; syntax checked locally. The available GitHub workflow run listing returned no run at the time of verification. Do not record this qualification as passed until actual CI results are available. The local Chromium executable is unavailable and there is no local standalone PostgreSQL server; existing 5A disposable WASM tests remain the last verified execution.

## Hosted Supabase remaining gate

No isolated active preview branch was found. A separate Supabase preview branch (synthetic data only) requires the owner's cost authorization; no branch was created. Consult actual provider quote, then qualify staged migrations and Edge transport, true hosted Auth, isolated role accounts, transport recovery, and measure actual request sizes/latency. Remove or pause the staging resource when qualification is complete according to owner authorization and provider capabilities. Do not merge main, publish Pages, grant live roles, or alter live scheduling during this work.
