# Century architecture

**Commissioner decision · December 23, 2026 · Adopted**

Century has two independently versioned engines. The **Match Engine** simulates a fixture. The **Universe Engine** advances the sporting world through time and determines the lasting consequences of accepted results. **Infrastructure** supports both. The Registry is the interface for viewing records, making sporting decisions and administering operations.

## Development roadmaps

| Owner | Question | Current work |
| --- | --- | --- |
| [Match Engine](ENGINE_V3_ROADMAP.md) | What happens on the field? | December regular play uses v2. Begin v3 with fatigue, substitutions and fouls. |
| [Universe Engine](UNIVERSE_ENGINE_ROADMAP.md) | Who plays, when, and what changes afterward? | Validate the first ordinary transition and January operations before designating v1.0. |
| [Infrastructure](INFRASTRUCTURE_ROADMAP.md) | Can both engines run and recover reliably at the required scale and cost? | Qualify journal checkpoints alongside gameplay research and before increasing match volume. |

These are responsibility and release boundaries within the existing repository. The current workers, shared code, databases and deployment units can remain in place. This decision changes no sporting rule, match result, release authorization or maintenance window.

## From the calendar to an accepted result

1. **Prepare.** The Universe Engine checks the approved competition, kickoff, rest, registrations, availability and pending decisions. It selects the applicable Match Engine version, resolves the venue and weather, and fixes the squads, tactics, rules, fixture purpose, seed and permitted pre-match information.
2. **Simulate.** The Match Engine uses those inputs to produce the score, events, player statistics and incident evidence. Its simulation can be replayed without advancing the calendar or committing a result.
3. **Accept.** The Universe Engine validates the evidence against the fixture. Acceptance applies consequences once. A retry must recover the same result. A correction retains the original evidence and reconciles affected records under the [competition policy](COMPETITION_POLICY_V1.md).
4. **Continue.** The Universe Engine updates availability, competition records and eligible future work. A pending sporting decision blocks only work that depends on it. The Registry exposes that decision to the Commissioner and operational faults to Technical Administration.
5. **Recover.** Infrastructure provides scheduling, job ownership, storage, verification and recovery throughout. A completed scheduled job alone cannot establish an accepted sporting result.

Fixture purpose and execution mode are independent. A test of a league match or an exhibition leaves no sporting effects. An official exhibition has a separate record. The [adopted exhibition policy](UNIVERSE_ENGINE_ROADMAP.md#availability-and-exhibitions) still needs implementation and verification.

## Shared responsibilities

| Area | Universe Engine | Match Engine |
| --- | --- | --- |
| Injury and discipline | Check eligibility, process reviews, track recovery and suspension service | Generate incidents, injury evidence, calls and in-match penalties |
| Workload and travel | Supply elapsed rest, recent minutes, distance and prior availability | Apply approved starting conditions, exertion, bench recovery and substitutions |
| Coaches and scouting | Manage appointments, learning, personnel choices and evidence available before kickoff | Execute tactics and in-match adjustments |
| Psychology and chemistry | Maintain history, familiarity and competitive stakes | Model responses during play |
| Venue and weather | Select venue, obtain conditions and record fallback use | Apply the effect on play |
| Signing Showcase | Form temporary squads, check unsigned status, maintain records and inform recruitment | Model effort, judgment and risk under selection pressure |

This table assigns ownership of proposed features as well as existing ones. For instance, a future workload effect needs evidence from both engines before adoption.

## Current implementation

- The [regular runner](../supabase/functions/run-regular-season/index.ts) and [population clock](../supabase/functions/run-population-calendar/index.ts) check for different kinds of work. A month can advance even when no match is due. The latter coordinates [population assessments](../supabase/functions/manage-matches/population-calendar-worker.ts), [world progression](../supabase/functions/manage-matches/world-progression-worker.ts) and [competition administration](../supabase/functions/manage-matches/autonomous-competition-worker.ts). Each workflow has its own eligibility and release checks.
- The [season planner](../supabase/functions/manage-matches/season-format.ts) and [transition model](../supabase/functions/manage-matches/season-transition.ts) belong to the Universe Engine. So do the [player generator](../packages/simulation-core/src/playerFactory.ts), [development model](../packages/simulation-core/src/development.ts) and [pool lifecycle](../packages/simulation-core/src/poolLifecycle.ts). They keep their own versions. The shared core supplies authoritative attributes, generation, development and role calculations.
- [Versioned simulation](../supabase/functions/manage-matches/v2/dispatch.ts) selects the implementation associated with a fixture. The [execution service](../supabase/functions/manage-matches/v2/execution.ts) can host simulation and acceptance together. They still serve distinct responsibilities.

## Records and authority

Supabase/PostgreSQL holds authoritative sporting records. Use stable player identities and one authoritative ratings history per player. Current values are continuous, with rounded 1–20 values for ordinary display. Preserve historical season snapshots and keep hidden generation and development values private. Authorized users can view Registry data. Creation, development and retirement remain privileged backend operations. The Commissioner can configure future generation but cannot directly edit individual abilities.

The men's league began in November 2026 with 900 players and 18 clubs of 35. The women's league will begin with its own Season 1 and founding population. Independent leagues have their own calendars, registrations and histories. A [population](PLAYER_DATABASE_ARCHITECTURE.md) can supply more than one competition. A cup appearance never triggers a second [monthly assessment](POPULATION_CALENDAR_DEVELOPMENT.md).

## Versioning and decisions

- The Commissioner adopted independent release timing for [Registry appearance changes](INFRASTRUCTURE_ROADMAP.md#registry-appearance-changes) on December 24, 2026. Validated visual changes that preserve the underlying data and behavior may ship outside maintenance windows.
- Keep Match Engine releases independent of Universe Engine releases. Preserve the [original gameplay baseline](MATCH_ENGINE_V0_RELEASE.md), existing engine identifiers, generator versions, model versions, rules, input snapshots, seeds and event evidence. A new version must leave earlier records replayable.
- For a change spanning engines, identify the inputs and outputs that change, the compatible versions and the behavior for older fixtures. Test the handoff, including retries and corrections, before changing live behavior. Infrastructure has its own release history and must demonstrate sporting equivalence for operational changes.
- Record each proposal on its owning roadmap. Link dependent work from the others. Record the date, evidence, version, decision and rationale, including deferrals. Track production approval, deployment and verification separately. The adopted rules and Technical Apparatus govern operations.
