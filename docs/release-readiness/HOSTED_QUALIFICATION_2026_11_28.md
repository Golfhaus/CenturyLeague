# Hosted qualification — November 28, 2026

**Disposition: hold v2 activation.** The existing Century Supabase project was used after the Free plan rejected creation of a preview branch and the commissioner selected the existing project. A separately named, token-restricted standalone test function exercised only fixed fictional input; it contained no database calls, live roster, official seeds, or credential readers. Existing match/generator endpoints were not redeployed. After testing it was replaced by a JWT-protected inert 410 response; no diagnostic computation remains reachable through that function.

## Results

The reference fixtures were exported by the complete official-v2 isolated test (56 checks passed) under the pinned, qualified Node 24.22.3 `--no-maglev` runtime. Both engines were dispatched through the unchanged mirror. All three fixture scores, event counts, and clocks agreed in the actual hosted Supabase Edge runtime (reported compatibility Deno 2.1.4; V8 11.6.189.12). Exact full hashes differed. Under the **existing** coordinate replay policy, all non-coordinate result fields matched, the only differences were named lateral event coordinates within the preexisting 8-ULP and 1e-12 metre limits:

| Fixture | Score | Events | Coordinate differences | Max ULP | Max delta (m) |
|---|---|---:|---:|---:|---:|
| v2 opening | 82–100 | 3934 | 92 | 4 | 1.4211e-14 |
| v2 second | 100–54 | 5128 | 73 | 2 | 7.1054e-15 |
| v1 legacy | 100–97 | 4966 | 4 | 1 | 8.8818e-16 |

Two repeated actual hosted paired runs (opening, second, repeat opening in one invocation) retained the first snapshot byte-for-byte and reproduced the hosted opening hash. They took 1.31 and 1.92 seconds including canonical comparison, not the full official database workflow. Single simulations took 0.377–0.683 seconds in the comparison pass. The published hosted CPU ceiling is 2 seconds per request; these elapsed times are not direct CPU measurements and do not establish full workflow budget. No broader replay tolerance was introduced.

**Blocking result:** portable numeric-retention warm-up probe gave intermittent false readings on hosted runtime, including both paired runs and three of four match checks in the comparison pass. It passed 20 consecutive local no-Maglev checks. Unlike the native laboratory test, the portable probe does not force the optimizer; the observed failure establishes an unresolved qualification issue, not proof of the same specific V8 defect on this runtime. Do not disregard it because sporting scores happen to agree. Retain frozen rules, source, and seeds. A compatible controlled Node execution environment with `--no-maglev` is the preferred next route; keep Supabase as authoritative registry and scheduler, but qualify the complete replay/acceptance execution path on the chosen host before activating v2. An isolated hosted database trial, import, and real clock/concurrency test remain outstanding.

## Legacy tournament repair (separate from v2)

At first inspection M37 was already officially accepted by a previous workflow, 37 accepted inaugural matches and journal revision 48. Its runner still held an expired lease with attempt 1. The isolated 60-check regression tested both sole-expired-job redispatch and reconciliation of an already accepted official result without dispatch or replay. The narrow live dispatcher replacement was applied as migration `20261128180442_repair_inaugural_expired_dispatch` (owner/rights and existing singleton-safe updates preserved). The existing minute clock reconciled M37 at 13:05 Eastern. M37 is `accepted`, code `accepted_reconciled`, attempt count still one, active job/lease cleared, runner enabled/unpaused. Official accepted count remains 37 and journal revision remains 48. No result or gameplay was changed; no premature M38 was dispatched. Remaining inaugural games use v1.

## Deployment preparation

Rebuilt and independently verified the historical archive import locally: 788,832 rows, 90 venue-years, exact 8760/8784 hour counts, 636,253,948 bytes, SHA-256 `93a13c2787094c0b54ad64b9215edbbf5ef84608255d71bc24d47b5becf40d0f`. CSV is regenerable with the existing preparation script; not committed or imported. Registry typecheck/build, frozen v2 mirror and baseline lock passed. Eight v2 migrations remain unapplied; new regular-season function, tariff and registration gates, archive and official December season remain inactive. The legacy reliability migration was deployed separately and must not be reapplied in the v2 rollout.

Full sanitized observations: `hosted-qualification-2026-11-28.json`. Reproduction: export synthetic fixture inputs via `CENTURY_HOSTED_FIXTURE_EXPORT` with `validate-official-v2.mjs`, run `scripts/hosted-qualification/compare-reference.mjs` under `--no-maglev` to derive expected non-coordinate hashes and coordinate values, then package `scripts/hosted-qualification/probe.ts` and the pinned relative mirror dependencies with generated `fixtures.json` and `credential.ts` (one-time token hash, never commit credentials). A request is restricted to an enumerated case; it cannot supply a seed or real data. The original hosted endpoint is inert; redeploy a diagnostic only with appropriate authorization.
