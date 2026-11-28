# December 2026 release-readiness review — November 28

**Decision: development qualified; production activation not yet ready.** Read-only inspection of production at approximately 07:05 Eastern, against development commit `a7ae6907a3aa90543828f7b9e6ae177b0c584b18`. No live updates, simulations, sanctions, deployments, gates or clock changes were performed. This records the review and additional isolated clock regression, not release authority.

## Read-only live evidence

- Production main remains `3bbf8814a521758252fb23bc1a52fbaa1e5573b6`; Registry deployment is configured for GitHub Pages from main. Production Supabase has 24 applied migrations through the November 4 scheduler repair, three active Edge functions (`generate-players`, `manage-matches`, `run-official-fixture`), and no development database branches reported. The eight subsequent v2/venue/season/recruitment/discipline migrations and regular runner function are not deployed. This review inspected source and backend state, not a signed-in production browser rendering.
- Inaugural tournament active: 36 accepted results of 37 currently materialized fixtures; men’s official journal revision 47, engine source `c221b03cd89fb52ea13294a6686e47f9ded99a08f77b0c520fe5498657f58bc5`. Men's v1 activation is enabled, women's format and activation remain deferred. No December season registered. M38 is slated for Dec 1; M39 conditional on Dec 4. All 18 founding rosters contain 35 players; 900 population rows.
- **Immediate tournament issue:** M37 scheduled Nov 27, 19:00 Eastern; one retained unaccepted proposal at 19:00:09 Eastern. Runner job remained running (attempt 1) with expired lease at 19:03:05; clock enabled/unpaused, 780 successful cron invocations over the inspected 13 hours, no further dispatch-eligible jobs. Production dispatcher expressly filters to queued/retry/blocked and does not check active job when no other job is due. Claim recovers expired jobs but the clock does not call it in this state. The retained proposal is not an accepted result. Recover it through the existing v1 official replay/acceptance mechanism, not by generating another result. Obtain separate authorization for tournament operations and any narrow legacy-clock repair; verify M38 and conditional M39 can progress and close. No changes to the engine or result are required to correct the dispatch defect. The exact cause of the initial lost completion acknowledgement has not been verified.
- The **v2 dispatcher explicitly admits an expired active job even with no other job ready**. Added an isolated rollback-only clock regression tests dispatch of the sole expired job, reclaims original job/command identity and fences the old lease; passed 103 checks. No gameplay change.

## Fresh candidate regression results

| Check | Result |
|---|---|
| Frozen v2 mirror / legacy baseline lock | Passed; six mirrored files, unchanged source `951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7` |
| Registry typecheck and production build | Passed |
| Season format | Passed; 51 slots exact workbook, 50 guaranteed, rest rules, both series paths, ties and eight movements |
| Founding/ordinary/quarterly transitions | Passed isolated; 900 developed, zero player movement/retirement, 630 assigned, 18×35 founding |
| Transition schema | Passed isolated with 27 actual migrations, gated founding and quarterly registration |
| Official v2 integration | 56 checks passed, exact replay |
| Regular runner | 103 checks passed including sole expired lease; four actual synthetic matches, weather/proposal/acceptance lost reply recovery, series branches |
| Pure disciplinary tariff | Passed; prior 116-check stress-runner evidence includes atomic sanction, rollback, suspension eligibility and substitution of commissioner review on technical correction |
| Legacy scheduled runner | 55 checks passed (does not exercise sole expired-job clock deadlock; see live evidence above) |
| Historical archive | All 18 venues, 90 files, 788,832 distinct venue-hour records, 54 deterministic selections and reverse-order checks passed; manifest `74edaae4524c41be6cf75631493e5b82ef7abd824a98be8ecaee9a2439c711bd` |

The earlier December 50-match rehearsal is accepted only as isolated, provisional qualification with 36 actual accepted inaugural results and provisional unresolved placements. Its manually dismissed rehearsal-only referrals were not an official tariff. Later discipline shadow/stress work qualifies tariff integration, not the entire season trajectory with those automatic bans. No rehearsal outcomes should become official results. The live tournament must supply actual standings, injuries, sanctions and form.

## Registry surfaces

| Main currently | Candidate | December priority |
|---|---|---|
| Dashboard Generate One Player and Generate Population: “Backend next” | Already wired to authenticated generator and commit operations; candidate labels Available | Stale labels; smoke check after deployment |
| Dashboard Export Population: “Backend next” | Existing filtered CSV from database screen, candidate Available | Stale label; select all applicable players for full export |
| Dashboard Advance Season: “Backend next”; Development planned surface | Saved transition + gated atomic registration and movement history | Required founding registration; no independent unrestricted monthly advance |
| Retired Players planned surface | Player database filtered to retired | Available in candidate; no founding retirements expected |
| Generator Settings planned surface | Still placeholder; no arbitrary commissioner editing of generator versions | Defer; existing active generator suffices |
| Venues absent | Venue display and immutable fixture/venue binding | Required; verify all 18 assignments |
| Official Center legacy release row and tournament worker | Season Center, transition, distinct regular runner, conditions, tariff UI | Required; activation row is legacy, not proof of v2 readiness. Distinct gate/status display improvement useful; backend fails closed. |

Logical league and pool IDs and configurable formats are supported, but physically independent pools of the same category, later mergers, broader cross-stage formats, and a fully operational separate women's league are future work. Do not silently mix player populations. Public movement-history terminology means registry-visible committed records, not public unauthenticated data.

## Release sequence: before December 8 at 19:00 Eastern

1. **Now:** complete isolated hosted-runtime qualification using a non-production target (no existing development branch was reported). Validate numeric-retention probe, exact v2 and v1 replay, Edge resource budgets, actual database permissions, import and clock/lease race behavior. Use the pinned engine; no source/seed substitutions. Do not assume Node `--no-maglev` qualifies hosted Deno. If hosted runtime fails, qualify a compatible execution environment before activation. Prepare a recoverable deployment/rollback record and migration ordering; not a production migration on the live tournament.
2. **Tournament:** recover M37's retained proposal using exact v1 replay; handle its actual incidents. Accept actual M38 and M39 if needed. Close only after all required matches and reviews. Preserve original journal and v1 correction/replay path. This can be done separately from v2 staging.
3. **Calendar decision:** Dec 8–27 retains Dec 25 at 19:00 as normal Friday match. Confirm calendar before registering immutable plan; if changed, validate allowed turnaround cadence and affected slots. No holiday exception is assumed. Dec 1 grand final and Dec 4 reset (if required) do not cause a player movement window in the founding transition.
4. **Approved controlled rollout:** apply additive eight migrations in filename order, deploy compatible `manage-matches` and independent `run-regular-season`, import archive transactionally (788,832 rows, expected venue-year counts, manifest provenance; prepared CSV ~607 MB; no live import yet). Check 18 actual venue/team assignments; preserve current legacy worker and journal. Keep new release gates, ordinary movement, and new clock disabled until verified. Deploy matching Registry front end after backend compatibility. Qualification should include visible commissioning flow, not merely successful build.
5. **Canonical founding transition:** calculate and save plan using closed tournament's real placements; check 51 slots, 48 lower-division matches and two guaranteed championship matches plus reservation. Use live final population and coaches: 35 per club, no signings, exits, trades, retirements or coaching changes; advance one monthly development checkpoint only; preserve injuries/suspensions/streaks and exact source hash. Enable founding registration only after approval (`ordinary_enabled=false`); register and verify exact receipt and idempotency.
6. **Competition registration:** enable specifically approved v2 and separate discipline tariff before registration; verify immutable definition pins exact v2 and tariff `century-discipline-v2-interim-v1`; 50 materialized fixtures, 51 reserved slots. Review date/venue/roster/seed/journal proofs. Activate explicitly, not solely on a date. Verify newly independent regular runner control dedicated credential and scope, then enable and install separate minute clock. Expect weather at kickoff minus 30 minutes (Dec 8, 18:30 Eastern first), then matches at 19:00; 100 jobs, optionally 102 if third championship match needed. Check no early dispatch, real weather/fallback and accepted-only standings; no alteration to inaugural history.
7. **Operating December:** monitor first matchday, confirm weather/condition pins and exact replay, atomic acceptance and automatic tariff, commissioner exception routing, queue statuses and no duplicate results. Have reasoned pause/recovery available. Stop on failed qualification or unresolved official evidence; a stopped worker does not authorize rerolling outcomes.

## January and later — not December blockers

- Ordinary transition mechanics and performance evidence passed, but contextual recruitment is not unconditionally qualified (initial 9.84% catch-up then decreasing changes, versus nonbinding 2–3.5% monthly reference). Keep ordinary registration gate off until approved; use actual December accepted evidence, first quarterly class and exact 35 roster requirement. Daily autonomous claims currently calculated in order and registered atomically; live daily automation remains separate, and emergency vacancies may require commissioner decision. Qualify before ordinary window opens after December's last match, not merely before January kickoff.
- Coaching movement moratorium through April unless commissioner releases earlier with an approved process; May 2027 is earliest planned possibility, not automatic. Coaching personality/tactical learning and non-convergence monitoring, budgets/player preferences, richer misconduct taxonomy, venue certification/weather postponements and forfeits deferred.

Referenced evidence: `docs/official-v2/README.md`, `docs/regular-v2-runner/README.md`, `docs/discipline-tariff/integration-verification.json`, `docs/december-rehearsal/README.md`, `docs/recruitment-contextual/README.md`, `docs/season-management/README.md`, and consolidated rulebook provisions in `docs/rulebook/`.
