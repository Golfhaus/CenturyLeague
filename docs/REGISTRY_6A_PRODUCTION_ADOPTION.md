# Registry modernization — increment 6A production backend adoption

**Completed December 7, 2026 (ET), 03:53–03:56 UTC December 8.** Owner specifically authorized production changes after a verified full logical database backup. This is the backend-only gate; no main merge, Pages publish, new autonomous activation, or changes to the established regular fixture runner.

## Recovery gate

The operator exported the provider-supported logical roles, schema and data dumps, verified all component SHA-256 checksums, compressed and encrypted the archive with AES-256, and verified decryptability against the plaintext archive checksum. The encrypted archive (58,827,045 bytes) and checksum are stored off-site in an owner-only private Google Drive folder; the provider-returned SHA-256 and byte count exactly match the original. Private file identifiers and passphrases are deliberately omitted from this public repository. Storage object count was zero. The targeted pre-release function/SQL recovery capture is separately retained privately. No paid plan or preview branch was created.

## Qualified source and live ledger

Candidate e128bc8efd37cc63ad5069236c355fea1ac7638d passed all four disposable jobs in GitHub Actions run 47911318257. The pre-adoption development branch was 68 commits ahead and zero behind main 129205bef1306c8febeae36c0e4e58d40e9b1488; the one subsequent commit only changed qualification and precheck documentation. Exact Git blob hashes of the eight pending migrations matched the qualified files. The existing four calendar migrations matched earlier ledger definitions byte-for-byte and were not rerun.

| Candidate file ID | Hosted ledger version | Name |
|---|---|---|
| 20261207100000 | 20261208035344 | registry_commissioner_action_notices_v1 |
| 20261207110000 | 20261208035353 | registry_roles_technical_audit_v1 |
| 20261207120000 | 20261208035359 | registry_world_progression_v1 |
| 20261207130000 | 20261208035400 | registry_autonomous_competitions_v1 |
| 20261207140000 | 20261208035413 | registry_world_qualification_reconciliation_v1 |
| 20261207150000 | 20261208035415 | registry_player_profiles_v1 |
| 20261207160000 | 20261208035417 | registry_club_coach_profiles_v1 |
| 20261207170000 | 20261208035418 | registry_competition_reference_v1 |

All eight hosted ledger statements were verified against the source SHA-256 values and exact byte lengths. The provider's second-resolution migration timestamp caused one duplicate-version transaction failure; verification found the failed fifth migration absent and its new function absent, then the retry and remaining migrations succeeded. Ledger count 52 -> 60.

## Coordinated Edge adoption

| Function | Previous -> deployed version | Gateway JWT |
|---|---|---|
| generate-players | 6 -> 7 | Existing off; verifies its own auth |
| manage-matches | 14 -> 15 | On |
| run-population-calendar | 1 -> 2 | Existing off; independently authorizes scoped bearer |

All three report ACTIVE. Readback matched qualified runtime source files; the bundle provider omitted a dependency used only by a type import and returned an empty type-only module, neither of which has runtime execution. Existing run-regular-season v2, run-official-fixture v2, dispatch-commissioner-push v2, and qualification v8 were unchanged.

## Live checks

- Before and after: 44 accepted match results, 94 fixtures; identical result and fixture identity SHA-256 fingerprints. All 50 match and 50 weather jobs queued with identical job identity, status and schedule fingerprint; runner enabled, not paused, no in-flight job. Next weather preparation December 8 18:30 ET; first match December 8 19:00 ET.
- Legacy commissioner backfill provided viewer, commissioner and technical roles to the existing authorized account; zero unauthorized elevations. RLS enabled with self-only authenticated SELECT policy. Technical and auto-execution RPCs restrict execute to service_role; directory/projection RPCs accept authenticated access and not anonymous access. Technical history read succeeded, with zero entries, and world progression status read returned one population.
- The existing December population assessment remains complete; existing calendar stays enabled. Three existing active cron jobs unchanged with latest runs succeeded; no new calendar receipts or activated scopes. Zero new world progression policies, approved calendars, runner releases or exhibition approvals; both new candidate work queues empty. No new progression activity activated.
- Provider advisor checks completed with no critical findings, with warnings regarding leaked-password protection disabled and nine intentionally authenticated SECURITY DEFINER projections. The projections use membership guards and were tested in the isolated stack. Keep these warnings on the follow-up review; no provider settings changed.
- The legacy Registry remains published, and its sign-in page loads. An actual hosted authenticated browser session was not available at this gate; no new match or autonomous worker execution was forced. No post-deployment Edge invocation evidence in the short log window. Host authenticated smoke, new UI publication, and real invocation/latency measurements remain future checkpoints. The old UI may not provide a required explicit technical-action reason; avoid manual technical operations in the transitional interval and coordinate the UI release.

## Next gate

6B: explicitly approved frontend publication and authenticated hosted smoke; no newly autonomous releases or schedules without separate approval. Recheck the integration branch, live match queue, and compatibility before main/Pages publication. Maintain the verified off-site backup; a restore requires independently reviewed authorization and must not overwrite later accepted results. Keep the Technical Apparatus aligned with actual approved workflow activation rather than mere installed infrastructure.
