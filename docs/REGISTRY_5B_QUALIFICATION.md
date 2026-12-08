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

Important: the four calendar architecture migrations are **byte-for-byte identical** to the candidate's first four December 7 files. The hosted ledger stored one complete statement string per migration; read-only SQL SHA-256 and byte length match all four exact branch files. Their timestamps differ, so do not rerun or repair the ledger based on timestamp alone. The eight Registry-specific migrations have not been applied. The existing calendar Edge worker is already deployed from the independent architecture work. Treat it as a production dependency, not a new installation. No scheduler invocation or setting has been changed here.

Observed active function versions: manage-matches 14 (gateway JWT verification on); generate-players 6 (off, its own verification); run-population-calendar 1; run-regular-season 2; run-official-fixture 2; dispatch-commissioner-push 2; century-v2-qualification-20261128 8. No credentials, live records or data mutations were requested or performed.

## Disposable CI qualification

The new branch-only workflow `.github/workflows/registry-qualification.yml` defines independent PostgreSQL 17 containers for the integrated lifecycle and scheduled runner, never pointing at production. The browser job builds the actual Registry with a deliberately non-resolving fixture domain, runs Chromium at four viewport/theme/role combinations, intercepts all external requests, and tests navigation, selected competition/match, independent player database, role-specific controls, mobile More, and error/overflow checks. Mock session and payloads test UI only; they do not establish real hosted Auth, authorization, Edge or resource latency.

**Passed on GitHub Actions run [47907333851](https://github.com/Golfhaus/CenturyLeague/actions/runs/47907333851), commit `ee4245871c763cda2ecc90839893fe7cc245e5b5`.** All four jobs succeeded: integrated lifecycle on real PostgreSQL 17 (29 actual migrations, genuine concurrent sessions); scheduled runner (69 checks, concurrent claims and lost acceptance reply recovery); real Supabase local Auth/REST/Edge smoke (14 checks across five accounts); Chromium (320, 390, 768, 1440 px, four role/theme sessions). Browser fixture calls were 14/16/14/16; each layout fit the viewport and no production endpoint was used. Initial browser provisioning and selector failures were corrected, and the approved application lockfile was left intact. The CI production-mode browser build reports 170.48 kB gzip for its main bundle, not directly comparable with the prior locally measured 118.18 kB from a different dependency/build environment. Do not infer hosted savings from either build.

The real PostgreSQL jobs took place on independent disposable service containers. The Supabase CLI 3.0.0 job brought up and then stopped a full local stack with a fresh schema. Its 14 API checks verify real Auth-issued sessions, own role catalogs, public references, commissioner and technical Edge reads, multi-role operation and unregistered-account denial. It is not a hosted Supabase staging project and does not consume a project slot. No production writes occurred.

## Hosted Supabase remaining gate

The owner chose to remain on the Supabase Free plan. There is no paid preview branch and no free project slot available. Use the successful disposable full-stack alternative. Hosted provider credentials, delivery/latency/egress and actual production browser behavior remain post-deployment checks, not prerequisites assumed to have passed. No production deployment, scheduler or permission changes were made. Do not merge main, publish Pages, grant live roles, or alter live scheduling without explicit release authorization.

## Verified calendar migration correspondence

| Candidate identifier | Hosted identifier | Bytes | SHA-256 (both) |
|---|---|---:|---|
| 20261207010000 | 20261206225134 | 3869 | `2717d1051845706121a1e9acdac3ae7f4e9d4fa19ff3e4316933f25e8be9898e` |
| 20261207011000 | 20261206225139 | 7332 | `7e191aadaedf9d7350e3f8876bd769f700d3e1a929c985c576211e7d34354f42` |
| 20261207012000 | 20261206225143 | 14539 | `ef51d0a384a73c0d7bffb025373fb4e881ebbfeff53b54f04c3fa8ff12f15891` |
| 20261207013000 | 20261206225146 | 5269 | `bd0f29352f1a4fff920d578b93a205f970466902354f163f5826f718d02b8c19` |

Recheck the live ledger and exact definitions at the adoption gate.

## 5C combined end-to-end qualification — passed

Final isolated run [47911318257](https://github.com/Golfhaus/CenturyLeague/actions/runs/47911318257), candidate `e128bc8efd37cc63ad5069236c355fea1ac7638d`, succeeded in all four jobs. The full Supabase stack now also runs the compiled Registry against actual local Auth, PostgREST and Edge Functions. The five sessions use genuine local, one-use, server-generated magic links; no fabricated browser session, production credentials, hosted project or external request. The link is generated by the local Auth admin API; production email delivery itself is not tested. Every session signed out successfully.

| Account | CSS width | System theme | Actual local API requests | Outcome |
|---|---:|---|---:|---|
| Viewer | 320 | dark | 10 | Passed |
| Commissioner | 390 | light | 12 | Passed |
| Technical | 1440 | dark | 13 | Passed |
| Multi-role | 1440 | light | 19 | Passed |
| Unregistered | 390 | light | 4 | Correctly denied |

The tests browse the real empty sporting/directory projections, check competition scope, independent player database and workspace navigation, open real technical audit receipts where entitled, switch multi-role workspaces, and sign out. The independent synthetic browser test exercises populated competition fixture and match-return paths at all four widths. Actual lifecycle and runner tests again passed with genuine simultaneous PostgreSQL sessions. Supabase stopped and the local container network was removed. No production writes.

These local request counts and timings are diagnostic, not hosted consumption or egress. No managed Supabase preview or paid services were used. Hosted post-release smoke, real email delivery, billing measurements, verified recovery point and explicit owner rollout approval remain outstanding.
