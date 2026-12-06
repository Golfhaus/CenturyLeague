# Century Player Registry: population and competition architecture
Date: 2026-12-06. GitHub baseline review: Golfhaus/CenturyLeague, main tree a965d3a9a7906c70f6ad62138b0155e34454475c. Candidate branch; no production migration.

## Decision
A player database is a logical population, not a physical Supabase instance, and not a synonym for gender, league, season or event. Use the existing Postgres database and globally stable player UUIDs. This allows independent fictional competitions, shared side events and eventual absorption without copying ratings or rewriting accepted match evidence.

Examples:
- Century men's league: database century-men, primary life-cycle owner.
- Century women's league: century-women, independent lifecycle.
- Other men's league: other-men, distinct population and lifecycle even though category matches.
- Century men's cup or representative event: use century-men, its own competition ID and event rosters, no fresh player generation.
- Joint invitational: explicitly bind multiple sources; select event squads without changing permanent club ownership.
- Absorption: move ownership of selected players into target at agreed cutover, preserve UUIDs and permanent source provenance. Archive donor if appropriate, never delete the donor database or historical competitions.

## Evidence and constraints
| Existing code | Consequence |
| --- | --- |
| 0010_independent_leagues.sql | Category currently identifies league_state and season uniqueness. |
| 0011_enforce_single_league_batches.sql | Generator commit enforces category and season agreement only. |
| 0012_active_name_uniqueness.sql | Active names globally unique; generator reads global active names. |
| generate-players/index.ts | League state queried by category; user-supplied season category validated. |
| 20261101182939_founding_roster_import.sql | Founding roster import filters by category and assumes exactly 630 signed players. |
| 20261101185535_competition_result_acceptance.sql | Competitions already have independent IDs and pinned season roster snapshots. |
| 20261102111203_official_competition_registry.sql | Official release/readiness and immutable journal stream bound to category. |
| 20261126173000_season_management_v1.sql | Plan keys include league_key but roster/team validation still category-based. |
| 20261127010000_official_v2_integration.sql and 20261127180000_regular_v2_runner.sql | Official registration and scheduled execution must retain pinned identity and journal integrity. |
| PlayerDatabase.tsx | Current UI loads a global truncated list then filters by category. |

## First increment (implemented in this bundle)
New player_databases catalog (stable key, display label, category, optional legacy binding). Existing player and competition rows receive a required database key derived from the old category. Composite FK prevents category mismatches. Triggers default legacy inserts to their established database and reject unsupported independent writes or reassignments. Catalog can record future planned databases, but creation/activation is not exposed to ordinary users. All current gender/category policies and global name uniqueness remain unchanged. The original view stays intact; an invoker-security scoped view and database chooser support filtered paging and scoped CSV including player UUID.

A backend-only commissioner combination preflight counts players, source club assignments and active-name collisions; rejects self and cross-category combinations and explicitly disables execution. Existing player and competition rows retain IDs and non-scope fields. No journal rows, fixtures, ratings, results, or scheduling configuration are written by the migration. Apply migration before deploying revised Registry UI. Rollback UI first; retain catalog until no dependents exist. Back up and rehearse migration on a recent disposable production snapshot before approval.

## Target schema and authority boundaries (next cutover)
| Entity | Keys and role |
| --- | --- |
| player_databases | key, category, state planned/active/frozen/archived, lifecycle configuration and immutable identifier |
| league_instances | league UUID/key, owning player database, lifecycle owner mode, operational status; one active lifecycle owner per database |
| seasons | league_instance_id + season_number and league_instance_id + year/month unique; old IDs and category preserved |
| teams | league_instance_id + name unique; event entrants separate from permanent teams |
| players | stable UUID; immutable origin_database_key, current player_database_key; one population owner at a time |
| player_database_membership_history | player_id, database_key, effective interval, movement_id; no overlapping ownership periods |
| generation_batches | explicit player_database_key and eligibility season; preview token binds database, seed, generator version and active-name snapshot |
| development_runs / entry_windows | explicit owning league + database + season IDs; unique per owner and period, never per side event |
| competition_player_sources | competition_id + database_key, membership cutoff, selection policy; primary competition can use owning source, side events use one/many sources |
| event_rosters | competition_id, event_team_id, player_id, immutable snapshot/version; no mutation of current_team_id |
| player_availability | authoritative player UUID and date interval; shared recovery across participating sources for physical injuries, discipline scope explicitly configured |
| official_release_gates | league or competition policy ID—not category; preserve old gate as compatibility alias |
| official_journals | stable UUIDs anchored to operational scope; retain legacy journals and event hashes; new stream references prior cutover state by hash |
| database_combination | operation UUID, source/target, cutoff, selection manifest/hash, approvals, state, expected revisions, execution receipt |

Keep public player IDs, match inputs, accepted event hashes, ratings and age/development history intact. Do not hash-rewrite historical evidence or duplicate identities for side events. Read views can preserve former ownership as-of event date by joining history, not by filtering on current owner. Retired/exited players remain accessible in archives.

## Write-path changes before allowing new independent databases
1. Add league instance + season ownership; migrate category uniqueness to league-scoped constraints and build scoped indexes. Require explicit database keys for all new APIs; old API wrappers resolve only legacy IDs. Add DB-level composite FKs for season, player, batch and team ownership. Retain category checks as compatibility constraints, not routing.
2. Scope generator, name reservation, recruitment, pool exit, monthly development, retirement and team assignments by population. Maintain global active-name uniqueness initially (existing convention); if names are later scoped, allow identical names across independent populations, surface collisions on merger, never infer identity from name. Page all name reads and bind preview receipt to transaction/revision; enforce DB uniqueness and stale-preview rejection at commit. Scope and verify roster imports (630 is founding Century policy, not a global invariant).
3. Generalize policy/readiness, official journals and regular runner by league/operational scope. Use explicit competition-to-population source bindings and frozen roster snapshots. Side events default to no lifecycle ticks and separate standings; competitive side-event availability can propagate physical injuries using shared UUIDs, with discipline/recovery policies explicit. A cross-league event needs an eligibility and availability resolver spanning the named sources. Existing competition/result acceptance remains authoritative and idempotent.
4. UI: top-level database and league context, visible source badges on event setup; independent databases show own teams and season. Generate/transition/runner controls require owner role and explicit scope. Side events expose roster selection, not generation or retirement controls. Commissioner combination preview is read-only until a separately approved execution.
5. Add transaction-backed combination plan and apply RPC to a disposable snapshot. Source/target locks in deterministic order, freeze writers at shared effective boundary, validate no pending fixtures/transition or active incompatible availability, pin membership IDs and revisions. Review signed/free agents, retired/exited treatment, club mappings, calendar and eligibility, name conflicts, injuries and suspensions. Require commissioner approval and operation key. Recheck manifest under lock and reject drift. Atomically transfer chosen player ownership and insert history/receipt, map or release source clubs explicitly, archive/freeze donor only when warranted. Do not copy players or change UUIDs, prior matches, ratings or snapshots. If journals are separate, reconcile open availability into a new target projection with source event references; no historical journal merge. Abort transaction on any failure, repeat operation ID returns original receipt. Historical receipts immutable. No silent duplicate name merges.

## Qualification gates
- Legacy: identical player UUID/counts, active/free-agent/retired/exited counts, ratings/snapshot hashes, roster evidence, accepted result hashes and journal heads before/after; run existing generator, lifecycle, roster, official, v2 runner and season-management validation.
- Independent same-category leagues: overlapping month/season numbers and club names allowed; all generator, roster, lifecycle, runner and journal writes isolated. One lifecycle owner exactly; repeat development does not age anyone twice.
- Shared side event: eligible existing UUIDs only, no permanent team change, no generation/development, event-scoped stats, immutable pinned input; prior standings unaffected. Explicit policy for injuries, rest and suspensions, even across overlapping schedules.
- Combination: dry run, stale revision, duplicate operation replay, mid-transaction failure, name collisions, incompatible categories, unresolved club mapping, pending fixtures and preserved history. Counts reconcile source/target; no cloned players or orphaned snapshots. Test deterministic retry and recovery.
- Permissions: browser can read registered catalog, not write or invoke backend-only combination; service paths check commissioner and scope; operational credentials cannot enable production release gates.
- No December season interruption. Run on isolated data; do not deploy during active matchday or transition. New scopes remain blocked until all cutover validations and explicit approval.

## Open policy decisions
Default assumptions: same Supabase instance; same-category absorption; existing global active-name rule retained; players always have one owning population; side events may borrow multiple sources later; physical effects may carry across official events but competition suspensions do not automatically transfer absent rule. Source archive vs ongoing independent league, treatment of inactive players, club mergers and jointly sanctioned event rules are combination-specific decisions, not defaults to hard-code.

## Verification
The included PGlite script exercises actual repository migrations through initial competition result acceptance and the new catalog migration, using a disposable auth-role scaffold. It checks backfill, legacy insertion, nonlegacy rejection, preview, category mismatch, commissioner and browser permissions. Registry component and updated database types also pass a focused TypeScript check with the fetched source and existing local dependencies. It does not validate the full hosted schema, later cron/vault extensions, all current RPCs, production data, or the target-phase cutover. No hosted queries or writes were performed.

## December development cutover candidate (2026-12-06)
The companion migration assigns development_runs to the owning population and incoming calendar month, with a unique database/month constraint. Historical season IDs remain provenance. The founding transition's canonical source selects active players (including unsigned players) by population key and registration writes that key explicitly. Existing seed, model, calculations, release gates and roster snapshot transaction are unchanged. Independent same-category populations and side-event lifecycle execution remain disabled until the broader cutover. A failed or conflicting monthly receipt requires reconciliation, not a second automatic assessment.

Validation: isolated actual migration chain and 900 synthetic founding players; old and revised canonical input and development preview matched exactly; 630 rostered, 900 snapshots, zero retirement, repeated registration returned the original receipt, duplicate monthly run rejected. The catalog validator and focused Registry TypeScript check passed. Run the regression from repository root with node scripts/validate-population-development.mjs (PGlite dependency required). Controlled predecessor fixture is not a production snapshot.

Hosted read-only preflight: 900 active men, 630 assigned, no development runs, no catalog, no season plans/rehearsals/registrations; November current season; inaugural competition still marked active; founding release gate disabled. Do not run the assessment while this differs from the expected closed tournament state. Reconcile official tournament closure first, verify the migration against a disposable hosted snapshot and all later triggers, then stage catalog/development migration and compare the official population preview to the prior one before enabling registration. Do not change release gates or eligibility rules merely to pass validation.
