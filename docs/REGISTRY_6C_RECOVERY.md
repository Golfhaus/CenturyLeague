# Registry Phase 6C release assurance and targeted recovery
Status: all expanded qualification jobs passed; adoption recommended subject to separate explicit authorization and fresh maintenance preflight.
Candidate: d64929eb7215cfc52a8a5b88438ce95375696fd7.
Rollback SQL correction: d074ccfe925b0e70e8a593ad95a2aca1aedcc066.
Production source baseline: ff56d7e510df9f205e74341bcc6382356f898a11.

## Authority and evidence boundaries
The ordinary viewer account passed Eric's six browser acceptance checks against current Phase 6B: sign-in, directory, player, club, December competition/standings, and absence of commissioner/technical controls. This is not a hosted Phase 6C acceptance receipt.
The fresh Supabase/Auth/REST round trip passed run 48438535560 with identical baseline/restored fingerprints and zero production writes.
Expanded qualification passed run 48442396841 at source 61c47b79bba6fa3c117521b8bfd17fcaf08b261c. All four jobs passed: populated native PostgreSQL round trip, 69 scheduled-runner checks, compiled-browser/typecheck/build and real Supabase Auth/REST. The initial populated run 48442121246 exposed a test expectation error (closed-season runner was paused, not idle); the corrected test requires the same pause behavior before and after reversal. No production or candidate migration correction was needed.
The populated fixture starts with 900 generated players and 18 clubs. One regular competitive match and approved exhibitions are actually simulated. The remaining required January competitive results use explicitly synthetic, hash-chained fixture evidence. These are test records; neither their scores nor their outcomes are production evidence.

## Release prerequisites
1. Obtain separate explicit production adoption authorization. Do not merge main, deploy Pages, apply a hosted migration, change a runner or remove a branch under qualification authorization.
2. Recheck the exact source and migration hashes against the qualified commit and current main. Keep separate storage/calendar/UI work intact; rerun qualification for material reconciliation.
3. Capture current definitions, signatures, owners, grants, column privileges, helper dependencies, row policies, schema privileges, role memberships and the two source-table RLS flags. The SQL is specific to the verified Phase 6B configuration; a later baseline requires reconciliation and qualification.
4. Ensure no match execution, unresolved due result, active lease or near-term scheduled work conflicts with the maintenance interval. Keep runner configuration and dispatch credentials unchanged. A previously observed idle period is not a maintenance-window guarantee.
5. Preserve the current known-good Phase 6B frontend artifact and source identity separately from the aligned Phase 6C artifact. Verify recovery SQL and backup availability without exposing keys.

## Apply and observe (only after adoption authorization)
Apply the exact qualified migration atomically with fail-on-error execution, then deploy the aligned Phase 6C UI. Old Phase 6B calls can use default page-one parameters on Phase 6C; candidate callers explicitly send history offsets, so rollback must include the frontend.
Verify all nine owners, the NOLOGIN/NOBYPASSRLS owner, API membership exclusion, private gate, column exclusions and RLS configuration. Use ordinary real Auth/REST sessions for the sporting projections, deny unregistered/private/admin operations, and verify a commissioner/service operation without fabricating a result.
Compare runner enabled/paused/lease and scheduled-work state and sporting evidence against the maintenance baseline. Record intentional security-definer advisor dispositions, not a false all-clear.

## Targeted reversal
Rollback is a controlled procedure after an authorized release, not an automatic production action.
1. Reconfirm the qualified candidate is installed, no later dependent migration/role use has intervened, and a safe maintenance interval remains. Stop on drift; do not use CASCADE or expand application privileges.
2. Serve the preserved Phase 6B UI before reversal and quiesce candidate browser sessions. Cached Phase 6C pages sending p_history_offset must be reloaded; they are not compatible with restored Phase 6B signatures.
3. Execute scripts/rollback/phase6c-reversal.draft.sql as the non-superuser postgres deployment administrator with ON_ERROR_STOP. The draft filename denotes deployment gating, not permission to apply it automatically. Do not execute it through a multi-step frontend request.
4. The single transaction restores three original profile signatures, six retained public functions and private helper definitions/ACLs. It uses the administrator's existing SET-only membership, temporarily enabling inheritance for postgres through ownership restoration and role-privilege cleanup; it restores non-inheritance before removing the candidate-only role. Client roles gain no membership. It removes only the candidate policies and restores the two previously disabled RLS flags. It never restores tables or sporting data.
5. Any error before COMMIT requires rollback/connection termination, inspection and reconciliation. No partial-success claim or blind retry. The injected-failure test must demonstrate metadata and evidence remain in the adopted state.
6. After COMMIT, reload PostgREST schema, compare the security contract with the captured baseline, and compare all sporting, roster, journal, job, receipt and control table checksums with the state immediately before reversal. Records created after adoption must survive.
7. Reauthenticate as the viewer; test all nine sporting projections and privileged-operation denial. Verify registration replay/idempotency, runner behavior and authorized fresh test sporting work in isolation. For production, use read-only observations and normal existing workflow; do not generate test results.
8. Reconcile migration history explicitly. Reversal intentionally does not delete or rewrite historical migration records. Re-adoption requires a separately reviewed forward migration/history plan; never replay the old migration blindly.

## Adoption disposition
Recommendation: suitable for separately authorized production adoption in a verified maintenance interval. Qualification prerequisites are complete; no hosted adoption, main merge, Pages deployment or runner change was performed. Current production main remains ff56d7e510df9f205e74341bcc6382356f898a11. All 12 recovery definitions exactly matched the hosted baseline during the read-only preflight. The Phase 6C role is absent; the nine projections remain postgres-owned; the two source RLS flags remain disabled; the December runner remains enabled and unpaused. Recheck these conditions and backup/frontend artifact availability immediately before adoption.

Populated receipt: 81 tables, 905 player records (900 active), 53 accepted results before reversal; records produced after adoption were retained. Security before/after: 80352057efc778cc4544874d2effc8d48bae838ce2351fc7c3c54bc89d20fa44. Sporting evidence immediately before/after: 703fea74f3a350ad27dfa7eac726fcf2eb415f9e486c38759ce7eba1b634ead3. Injected pre-COMMIT failure restored the adopted state; all nine reverted sporting projections, registration replay, retained runner pause, a fresh simulated/accepted exhibition and duplicate prevention passed.

Real Auth receipt: baseline/restored 617cd2d93381ab3a539f9a447fcb31151c7a316297dc10c8e1e8a76f55b59cc2. Compiled Chromium fixture passed widths 320, 390, 768 and 1440 with viewer/commissioner and light/dark sessions. Browser fixture transport is synthetic and distinct from real Auth/REST qualification.

The Technical Apparatus v1.2 gains Amendment 1.2B (two appended pages), preserving all 16 original pages including Amendment 1.2A. Full hashes and job identities are in REGISTRY_6C_QUALIFICATION_RECEIPT.json. Production writes across qualification: zero.
