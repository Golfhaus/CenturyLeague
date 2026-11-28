# Century League v2 regular-season scheduled runner candidate

November 27, 2026. Branch-only integration; **not deployed, configured or enabled**. The existing inaugural worker, clock, token, control row, migration history and engine source are unchanged.

## Scheduled operations

The new independent queue is bound to a registered regular-season plan, official category journal and a dedicated runner credential. The control is disabled by default and cannot bind to a v1 competition. The scheduler reads the immutable plan and materialized fixtures, not an independently maintained copy of the calendar.

- Two jobs for every materialized fixture: **weather at kickoff minus 30 minutes; match at kickoff**. A normal December schedule has 50 mandatory fixtures, hence 100 jobs; if the championship is 1–1 after two accepted matches, the third fixture adds two jobs (102). A sweep creates neither job for Match 3.
- A one-minute recurring tick is the proposed production clock. The dispatcher reads only the configured endpoint and credential and dispatches one bounded job per invocation. Concurrent kickoff windows are processed in deterministic due-time/fixture order; actual wall-clock dispatch can be a few minutes after the logical kickoff, which remains pinned. Weather preparation uses the approved 30-minute acquisition window. A missed window or provider failure uses the verified archive, never invented weather.
- Weather pins, condition pins, seed, proposal and accepted event are immutable. A lost reply or expired lease reconciles with already-retained database evidence before resuming. Each job has a stable identity; match acceptance has its stable command ID. Lease expiration prevents stale workers performing further RPCs.
- Transient failures retry with a two-minute delay, at most three attempts per automatic budget. Commissioner review, invalid eligibility, voided sources and persistent technical errors remain visible and require a recorded decision/retry. The worker never imposes suspensions or decides corrections. Other independent fixtures may continue; an earlier outstanding match involving the same club blocks its later fixture.
- Phase-specific RPC permissions: weather jobs cannot stage or accept results; match jobs can act only on their exact fixture/competition/stream, with the saved command ID. The only allowed journal actions are accept and technical attempt. The dispatcher never exposes credential contents or backend error details.
- Same-team corrections use the prior audited replacement mechanism. Once a replacement is registered, the new fixture has separate jobs; original evidence is retained. A correction invalidating an already-materialized third championship match blocks further work and flags review.
- The queue records completion only when every required fixture has an active accepted result; no automatic championship winner, public draw, season closure or next-season registration is invented. Commissioner closure and standings finalization remain explicit.
- The Registry's Official Center has a separate regular-season runner panel showing kickoff/phase, teams, job status and attempts, filtering by weather, match or attention, and reasoned pause/resume/retry. It does not reveal credentials or allow editing scheduled times.

## Release and clock configuration (future authorized deployment)

1. Qualify the actual target runtime for the pinned engine, including the numeric retention check, deployed v2 replay and realistic CPU/memory/timeout budget. Apply the reviewed v2 integration and runner migrations and the verified venue archive import only after release approval.
2. After actual inaugural closure and December transition registration, register the saved December competition and verify fixture/venue/roster/hash identities. Activate separately using the commissioner process.
3. Deploy the dedicated `run-regular-season` function with the repository's dedicated bearer-token authentication configuration; do not replace the inaugural function. Use a fresh random 64-hex-character token stored in Vault. Store only its SHA-256, Vault ID, exact project endpoint, registered plan/pool/stream and commissioner ID in the new control table. Create the control disabled; do not expose the token to the frontend.
4. With explicit authorization, enable that control and install a separate owner-run one-minute recurring clock calling `private.dispatch_regular_v2_v1()` (suggested cron job name `century-regular-v2-runner-v1`). Verify no jobs execute before their due times, and confirm the original tournament clock and release identities are untouched. The migration itself installs no clock, control, credential or job.
5. Follow the Registry panel and runner logs. The clock need not be removed when all matches are accepted; the completed queue produces no further dispatch. Pause or retire the control after closure. A future season receives its own control and credential, with at most one enabled incomplete plan per pool.

## Qualification

```sh
node --no-maglev --experimental-transform-types experiments/match-conditions/validate-regular-v2-runner.mjs
npm run validate:scheduled-runner
node --no-maglev --experimental-transform-types experiments/match-conditions/validate-official-v2.mjs
node scripts/sync-official-v2.mjs --check
npm run typecheck
npm run build:registry
```

The integration test applies the actual relevant schema migrations in a disposable PostgreSQL/WASM database, registers a past-dated full synthetic season plan, and tests the real worker and acceptance RPCs with a controlled clock and mock weather provider. Four simultaneous opening matches are actually simulated and accepted. A controlled historical fallback, lost weather/proposal/acceptance acknowledgements, expired and paused leases, replay recovery, phase and scope checks, credential rejection and dispatch throttling are fault-tested. Both championship outcomes, eventual schedule completion, and a changed series after a previously materialized third slot are tested with rollback-only controlled accepted-result metadata. The full 50-match December rehearsal was previously verified independently and retained unchanged.

This is not a hosted clock/Edge runtime validation or a concurrent-independent-PostgreSQL-session test. The lease and scope SQL use row locks; qualification against hosted infrastructure and the actual deployed clock remains the final pre-release gate. No live writes were performed.

## Interim disciplinary tariff integration

See [approved v2 tariff and integration](../discipline-tariff/README.md). When the new regular competition pins the tariff, automatic dispositions are part of the same database transaction as acceptance; weather/runner schedule and the restricted runner RPC allowlist are unchanged. A lost response recovers the committed acceptance and sanctions together. Exceptional referrals remain unresolved and prevent affected later fixtures from running until commissioner disposition. The tariff release setting defaults off and must be enabled separately before registration at approved December rollout.
