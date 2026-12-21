# Scheduled match readiness and disciplinary recovery

Candidate for the next authorized maintenance window; no engine, scoring,
rosters, fixture identities, seed, weather-source policy, or Edge deployment changes.
Migration: `20261220013000_regular_v2_readiness.sql`.

## Behavior

* From the existing weather-preparation boundary (30 minutes before the
  scheduled kickoff), the Commissioner Inbox reports known blockers for required,
  unaccepted regular-season fixtures. The stable urgent notice identifies the match,
  kickoff, blocker(s) and, for discipline, the relevant players. Existing enabled
  push notifications use the same notice source. Expected weather preparation in
  progress is not a failure; observed weather retry/failure or absent weather
  evidence at kickoff is actionable. No warning is generated merely for the normal
  omission of an unnecessary championship third match.
* Other checks cover missing runner jobs, disabled/paused runner, release or
  fixture/engine identity, emergency or series constraints, previous outstanding
  match for either club, pending disciplinary/correction review, journal closure,
  minimum eligibility, changed saved eligibility, and observed execution failure.
  Unknown external failures cannot be forecast. A preflight projection exception
  is itself an actionable technical blocker, not a green light.
* A match blocked for commissioner review records the specific outstanding
  disciplinary cases against its job attempt. On the next routine dispatcher
  refresh after **all** those case decisions exist, it can requeue the original
  job, provided the rest of preflight is clear and the original weather pin exists.
  The original command identity, kickoff, pins and sporting evidence are retained;
  the runner still applies all ordinary execution and acceptance gates. Reconciliation
  of accepted or superseded matches wins before recovery. No generic historical
  block without case evidence is eligible, nor is an independent hold, correction
  review, roster shortage, or failed technical attempt. Requeue is audited once
  per blocked attempt. The original attempt count is preserved with a bounded
  refreshed retry budget.
* No additional polling service, schedule or notification preference is created.
  When the underlying readiness cause clears, the notice disappears. The
  existing delivery cycle determines delivery latency.

## Qualification and deployment

Run `node --no-maglev --experimental-transform-types experiments/match-conditions/validate-regular-v2-runner.mjs`
in the isolated test runtime. It exercises the exact SQL migration, synthetic
rollback-only journal faults, recovery/notification eligibility, and rollback;
the original regression tests retain authority for engine evidence, retries,
leases, accepted results, and series logic.

Before production: verify the exact reviewed Git head and passing checks,
reconcile every earlier authorized migration (especially emergency intake),
repeat isolated qualification on the combined tree, compare the existing
`refresh_regular_v2_jobs_v1` and Inbox wrapper definitions and grants, and
verify the approved backup and recovery gate. Confirm no in-flight lease or due
unaccepted fixture and no overlapping maintenance transaction; defer if unsafe.
Apply only this migration atomically via the established approved maintenance
mechanism. Verify function/trigger grants, intact Inbox/notification source,
control/queue and official result invariants, and no changed sporting evidence.
No live synthetic fixture, artificial review or worker invocation.

Immediate rollback: before later Inbox-wrapper migrations, execute
`scripts/rollback/regular-v2-readiness.sql` atomically; verify original definitions,
grants and runner state. Retain audit evidence, any completed matches, and any
legitimately requeued jobs: a rollback must not reverse sporting history. If a later
wrapper has been installed, qualify an adapted reversal first. Reconcile migration
bookkeeping according to the established maintenance procedure.
