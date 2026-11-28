# December production infrastructure rollout — November 28, 2026

**Installed and verified; no sporting activation.** Commissioner authorized the staged production infrastructure rollout. Before and after: original tournament on v1.0, 37 accepted matches, official journal revision 48, original enabled/unpaused inaugural runner, no active lease. No real match generated, accepted, modified or rerun. No ordinary acquisition, retirement, or development checkpoint performed. No new regular season or active control created. Existing production `run-official-fixture` v2 (function deployment version, not game engine) and `generate-players` v6 unchanged.

## Production migrations and weather

The nine additive migrations staged on the reviewed development branch were applied in dependency order. The earlier legacy scheduler repair was already present and was not reapplied. A tenth migration adds a private singleton compute configuration and a service-only invoker RPC that reads a single credential in existing Vault; no new browser access or new role obtains Vault privileges. Configuration is ready independently of v2 sporting release. The first attempt at the registration migration returned an unconfirmed error; migration history and table state were inspected before retrying, which succeeded. Migration names and exact live server timestamps are recorded below (the management API assigns actual timestamps, do not apply the same filename again via CLI). No existing roster records were modified; 18 venue versions and 18 assignments installed.

| Migration | Production version |
|---|---|
| founding_venues_v1 | 20261128222600 |
| season_management_v1 | 20261128222622 |
| season_transition_rehearsal_v1 | 20261128222623 |
| season_transition_registration_v1 | 20261128222707 |
| official_v2_integration | 20261128222713 |
| regular_v2_runner | 20261128222714 |
| recruitment_evidence_v1 | 20261128222715 |
| v2_discipline_tariff_integration | 20261128222716 |
| compact_weather_archive_v1 | 20261128222717 |
| v2_compute_backend_v1 | 20261128223044 |

All 90 source records match original source URLs/response hashes. **788,832 hourly records** across 18 venues and 90 venue-years were loaded via 23 bounded and independently atomic client-generated inserts (management API cannot COPY a local file), while activation was off. The compact SQL batch helper reconstructs the original immutable ID from venue/version, exact UTC hour and response digest; each generated ID was first compared against the verified CSV. Each venue-year digest of ID, timestamp and all six observations matches exactly on production readback. Legacy raw archive remains empty. The entire read view contains exactly 788,832 records; no duplicate raw copy. Production measured compact hours 167,059,456 bytes plus sources 188,416; total database 232,167,091 bytes (~232 MB), before small configuration changes. No paid upgrade. User-approved rollout does not make partially imported data usable; all official v2 gates remain off.

## Cross-host execution

`centurycompute` Neon deployment 3 is ready, with a fresh dedicated production token (only its hash on Neon); the bearer is stored in existing Supabase Vault. `read_v2_compute_backend_v1()` accepts no arbitrary selectors, runs as invoker, granted only to the existing service role. Anonymous/authenticated roles cannot execute it, and the private config is not writable by service role. Lazy lookup only on a v2 compute request; v1 routes do not need Neon. No credential in repo, client, logs or report. The compute endpoint is server-authenticated and has no Supabase DB credential, no official write ability.

`manage-matches` deployment 8 and `run-regular-season` deployment 1 installed. Former `manage-matches` deployment 7 source was recovered; 24/25 files match the prior main source, the one other file consists only of types and was stripped by the old hosted bundle. Existing legacy worker remains deployed unmodified. Both production endpoints reject unauthenticated requests (HTTP 401). A temporary token-restricted diagnostic (existing `century-v2-qualification-20261128` deployment 5) used the actual hosted Supabase service connection and Vault-backed execution adapter, no live records and no data writes. Full synthetic v2 opening result was computed in Neon, returned 82–100, 3,934 events and exact qualified SHA-256 `3d0a2a30a3e891a646825d77c490725f9a99d272509b5103bca088912d7d1232` in 5.55 s end-to-end. Diagnostic replaced by JWT-protected inert deployment 6; no DB or engine access remains. Production Neon compute stays ready, but only authorized server traffic can reach computation, and all sporting and registration gates are disabled.

## Checks and next gate

Vault configuration contract: 5 isolated checks passed including service read, disabled config, browser deny and service write deny. Protected v1 runner 60 checks passed; TypeScript adapter, Registry typecheck and build and unchanged engine pin passed. Post-migration security advisors had only the preexisting leaked-password protection warning and informational RLS-enabled-no-policy on controlled private tables (intentionally no public policies). Direct legacy competition read returned active tournament with 38 materialized fixtures, revision 48 and no tariff binding. Original active cron remains `century-inaugural-runner-v1` only. The regular-season clock/control is intentionally not installed until actual canonical December registration. Clock concurrency and actual inaugural closure remain outstanding; the production bridge smoke is not a full live sporting simulation.

The Registry was published from main commit `e892620ea31ee43dcbcf05f7b406ff8eca7e0170`. The live public entrypoint loaded `index-DPss_LZw.js`, confirming Venues, registration gated and season development/player movement; the obsolete Backend next label is absent. The live lazy OfficialCenter chunk `OfficialCenter-C9vudBDs.js` contains the distinct v2 gate caption. Signed-in rendering has not been visually inspected. The final read-only database measurement was 232,224,435 bytes (~46.4% of 500 MB); the existing category-level activation indicator explicitly does not represent v2 release. Generator Settings remains a future enhancement. The user's ongoing request to optimize operational per-match cost is captured in the previous integration report. Next action after actual tournament closure: resolve official incidents, finalize placements, confirm dates (including Dec 25), calculate and save canonical founding transition, verify player/coach continuity and all rosters, then authorize the separate gates/registration/runner. Do not enable v2 simply because infrastructure is ready. Ordinary registration remains off independently.
