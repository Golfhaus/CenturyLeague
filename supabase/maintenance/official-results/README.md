# Official result storage • December 20, 2026

Development and isolated qualification only. These files live outside the automatic migration directory. The approved maintenance process governs any later production adoption. No Edge, engine, client, roster, weather, journal retention, job or calendar changes.

## Storage contract

The official category journal keeps the full result. Its key is the fixture metadata's stream and the public proposal ID. The fixture ID, actor, and SHA-256 must also agree. The SHA-256 on the public row continues to identify the **complete** ledger. Never recompute it from the reference. New official proposals pass the existing full equality check, then the insert guard stores the compact representation. Existing immutability protections remain in force. Exhibition proposals keep full results. Validation streams stay separate.

| Consumer | Source after conversion |
| --- | --- |
| Fixture status, club and coach records, season snapshots, form history, championship sweep and split | Public scores, winner, team IDs and names in the existing JSON paths |
| Registered viewer match summary and player career stats | Existing RPC signatures, same membership gate, private lookup of accepted, nonvoided evidence |
| Transition and recruitment | Private proposal joined by stream, proposal, fixture and digest, with the existing event and recomputed hash checks |
| Official proposal, briefing, replay, scheduled retry, discipline and corrections | Existing scoped journal workflow |
| Exhibition proposal and replay | Existing full public proposal |

Any external report that used the public result directly for official players, events, pinned conditions, or duration needs the authorized official read path. Use official-proposal for commissioner review. The generic proposal/verification tools are for exhibitions. No frontend role may query the new private resolver. The non-login projection reader owns ten public projections after conversion, previously nine. Its new execution grant covers only the accepted-ledger function. No direct journal grant. The player-statistics function retains authenticated-only execution. Its rollback recreates that function under the original migration owner and can change its internal OID. No CASCADE.

## Evidence

Read-only production inventory on December 20, after Championship Match 2, found 73 official results, 73 exact journal and hash matches, 73 matching registered acceptances and inputs, zero failures, five exhibitions and three validation proposals. Live public JSONB totals were 30,710,638 bytes for official rows. The projected references measured 22,935 bytes, a difference of 30,687,703 bytes. The 34 v2 rows averaged 443,146 bytes saved. All 73 score, winner and team projections matched. Page reuse, new row versions, indexes and TOAST allocation affect actual physical savings. No database capacity has been reclaimed during qualification.

Isolated PGlite, Node 24.24.0 with Maglev disabled. Starting point 6d4b103b1e4e4d40b4a5b7b46a85aefd22559fa1. Run from the repository root with the locked dependencies and local compute. Leave hosted compute and test database variables unset.

```sh
npm run build:core
node --no-maglev --experimental-transform-types experiments/match-conditions/validate-regular-v2-runner.mjs --official-references
node --no-maglev --experimental-transform-types experiments/match-conditions/validate-regular-v2-runner.mjs --official-references --discipline-stress
node --no-maglev --experimental-transform-types scripts/validate-integrated-world-lifecycle.mjs --official-references
```

- Runner passed 211 checks and 231 under discipline stress. A separate copy with the readiness patch from 8a6aac3374a1a5d4f4dc05961b7d46f3ceabbd8c passed 240 and 260 respectively. These suites overlap. The runner fixture retains its historical notice assertions. The lifecycle suite loads the newer urgent-notice behavior.
- Real isolated simulation covered full journal reads, subsequent writes, retry after lost proposal and acceptance replies, conflicts, lease fencing, discipline, corrections and voids. Championship branches use controlled records. Form history was nonempty and matched before and after conversion.
- Lifecycle qualification used a synthetic predecessor, one simulated regular match, 49 controlled results and two exhibitions. The initial closeout attempt exposed synthetic inputs without playable weather envelopes. The fixture now supplies those inputs only for the late conversion audit. The lifecycle test compares the recruitment source, verifies a held decision, closure, finalization and successor preparation, and compares registered viewer results after rollback and reapplication.
- Seven warm samples for the three sequential viewer reads (player statistics, match detail and competition profile) gave medians of 102 ms with full copies and 123 ms with references. These include local assertion overhead. Recheck the 21 ms increase under hosted conditions.
- Fault injection covers missing public evidence, private tampering, mismatched references, wrong fixture, voided access, interruption with the immutable trigger suspended and a failed rollback immediately before commit. Public and private updates are rejected after conversion. Isolated tests do not reproduce hosted concurrency, traffic or production lock timing.

## Production checklist

1. Obtain release approval. Recheck the actual deployed revision, other maintenance, new consumers and dependent function definitions. Verify an independent restorable backup including the private journal and public registrations. The patch and the same-database rollback are insufficient for loss of the journal.
2. Confirm a quiet window with no active, pending or imminent execution. Use the same database owner and UTC session settings for all audits. Save the output of audit.sql, projection samples, grants, runner state and current sizes privately. Require zero failures, zero exhibition errors, zero active jobs and all official rows full. Investigate any inventory drift. Match the four pinned source bodies and check the reader role can be assumed.
3. Run apply.sql once as a single transaction with an executor that honors transaction boundaries and stops on error. It locks writes and briefly blocks proposal reads, refuses an active runner, reconciles both directions, converts under the exclusive lock, restores the named trigger and verifies references before commit. A lock timeout or drift aborts the operation. Reconcile an uncertain outcome using audit.sql before any further action.
4. Repeat audit.sql. Require unchanged identity and exhibition manifests, complete reference coverage and zero failures. Check authenticated and denied reads, all ten projection owners, both immutable triggers, fixture status, form, championship, transition evidence and runner health. Compare representative timings. Record live bytes and allocated bytes separately. Do not force a table rewrite to chase immediate file shrinkage.
5. For a confirmed committed conversion that fails acceptance, use rollback.sql in the same quiet window with verified journal integrity and no staged unmatched results. It also restores new accepted proposals saved after conversion. Repeat the baseline checks including nine original projection owners. If reconciliation fails, preserve evidence and investigate before recovery. Do not rerun a match or replace an accepted result.
