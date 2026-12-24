# Universe Engine roadmap

[Architecture](ARCHITECTURE.md) · [Match Engine](ENGINE_V3_ROADMAP.md) · [Infrastructure](INFRASTRUCTURE_ROADMAP.md)

**Adopted December 23, 2026.** The Universe Engine manages time, populations, clubs, competitions and the consequences of accepted results. Its components already operate at different stages of readiness. The collective v1.0 designation awaits evidence from the first ordinary transition and January operations.

## Milestones

Versions identify proposed capability groups. Development can overlap. Each sporting launch needs a separate decision. A feature that can use an existing compatible Match Engine does not have to wait for all of v3.

| Version | Scope | Evidence for adoption |
| --- | --- | --- |
| [1.0](#first-ordinary-transition) | Founding league, player lifecycle, movement and registration | One complete ordinary transition, validated January operations and successful recovery tests |
| [1.1](#scheduling-and-expansion) | Generalized schedules and franchise intake | Rehearse roster allocation, a complete season and the next promotion cycle at larger sizes |
| [1.2](#coaching-and-signing-showcases) | Coaching, scouting and Signing Showcases | Demonstrate useful scouting evidence and correct temporary team, injury and contract handling |
| [1.3](#independent-leagues) | Concurrent leagues and populations | Run independent seasons concurrently with no duplicate development or cross-population changes |
| [1.4](#cup-competition) | Knockout administration and shared eligibility | Complete an open draw through the final with transfers, delays, discipline and corrections |
| [1.5](#regional-pyramid) | Division VIII and regional movement | Reconcile every club across repeated, geographically uneven transitions |
| [2.0](#club-finances-and-recruitment) | Potential financial and contractual systems | Compare multi-season outcomes to current recruitment before deciding scope |

## First ordinary transition

The [population calendar](POPULATION_CALENDAR_DEVELOPMENT.md), [season transition](season-transition/README.md) and [Registry](REGISTRY_MODERNIZATION.md) provide the foundation. Follow Technical Apparatus 1.2F and the applicable approved release package for current operations.

- **Close the season.** Use actual final results and the actual last league matchday. Resolve dependent reviews and draws, confirm credits, movement priority, promotion and relegation. A delayed finish changes the window. Never invent missed dates.
- **Run the movement window.** From the day after the final matchday through the day before the next opener, run one simultaneous round per eligible date at 10 a.m. Eastern. Preserve contested priority, next-day release eligibility and transaction history. Resume interrupted rounds in order without duplicating claims. Ordinary recruitment uses free agency.
- **Manage each population.** At the quarterly openings following March, June, September and December, assess unsigned attrition and make new entrants available before the first round. Track retirements and other departures separately. Beginning with the January 2027 class, maintain at least the greater of 300 available unsigned players or 30% of distinct signed players rounded up, independently per population. Exclude restricted batches from available supply.
- **Advance the clock.** At 1 a.m. Eastern on the first of each month, apply development once to each eligible active player, including unsigned players. Respect the midnight–3 a.m. reservation and the later repeated 1 a.m. Process retirement against the current affiliation, reconcile vacancies, and avoid assessing already initialized entrants twice. A player in multiple competitions has one development history.
- **Register and verify.** For the first ordinary handoff, verify 18 complete rosters of 35, 630 distinct signed players, at least 300 available unsigned players and a single monthly assessment. Confirm valid dates, runner activation, January accepted fixtures, persistent availability and unchanged prior history. Record evidence and a separate decision before calling the collective engine v1.0.

### Current release dependencies

| Eastern date | Scope as of December 23, 2026 |
| --- | --- |
| December 24–27 | Rehearsal and readiness freeze. Only separately authorized rehearsal corrections may ship. Exercise delays, unresolved reviews, both Championship outcomes, retries and recovery. |
| December 28 | Conditional [January movement release](https://github.com/Golfhaus/CenturyLeague/blob/d14dc0c08990a613f51e1e2bb65c0ef654606bbd/supabase/maintenance/movement/README.md). Limited to the founding men's January transition. |
| December 29 | [Calendar PR #33](https://github.com/Golfhaus/CenturyLeague/pull/33) has a conditional 1 a.m. window requiring a verified December 28 release and clean preflight. |
| January 1, 2027 | First standalone monthly assessment. Verify receipt and reconciliation separately from registration. |

## Scheduling and expansion

The [calendar](season-management/README.md) must reflect every division in the approved format. PR #33 covers the automatic three-week schedule for four-club divisions and a two-club best-of-three Championship. Verify 51, 75 and 87 reserved slots through IV, VI and VII respectively, with only the decider conditional. Preserve the 60 elapsed hours between starts across competitions, reschedules and season boundaries.

**Separate expansion work remains.** Replace the 18-roster assumption in `register_official_v2_season_v1` with exact checks against approved membership. Qualify additions to a finalized predecessor, new coaches, venues and weather, supplemental player generation, protected first access, initial placement and priority. Preserve the current registrations until new formats are authorized. Test expansion with 26 clubs and 30 clubs, including 1,050 signed and at least 315 available unsigned at 30 clubs. Qualify [capacity](INFRASTRUCTURE_ROADMAP.md#capacity-and-cost) first.

## Availability and exhibitions

The December 22 [policy decision](COMPETITION_POLICY_V1.md) still requires implementation. Injuries in accepted official exhibitions follow the player through transfers and across exhibitions, league and cup play until recovery. Check eligibility before every fixture. Exhibition penalties end with the match. Exhibitions neither enforce nor serve competitive suspensions. Keep exhibition statistics separate.

Test injury exclusion, eligibility on the recovery date, repeated acceptance, corrections and a nonpersistent test of the same fixture. Coordinate with [Match review 6A](ENGINE_V3_ROADMAP.md#6a-exhibition-player-behavior). The Match Engine generates incidents. This engine applies the lasting effects.

## Coaching and Signing Showcases

- **Coaching.** Establish evaluation, dismissal and replacement policy before routine changes. The moratorium runs through April 2027 absent a separate decision. May is the first eligible season. Test the [coaching design](COACH_EXPERIMENTATION_V3.md) over 6, 12 and 24 simulated months. Maintain coach history, roster preferences and opponent observations here. Supply only prior evidence to [Match review 4](ENGINE_V3_ROADMAP.md#4-coaching-evolution-and-scouting).
- **Showcase.** Rehearse balanced temporary squads, coaches, venues and meaningful minutes. Decide how selection interacts with the daily signing round and players signed before kickoff. Check eligibility again, dissolve squads without changing club ownership, and retain legitimate exhibition records. Compare [Showcase behavior](ENGINE_V3_ROADMAP.md#6b-unsigned-player-showcases) with ordinary exhibitions.
- **Scouting.** Compare offers with and without role-specific observations, accounting for minutes and selection bias. Reward judgment and supporting play alongside scoring. Never guarantee an offer or alter underlying ratings for appearing. Start with a quarterly pilot if approved. Use subsequent signing outcomes and repeat participation to evaluate monthly events.

## Independent leagues

Give the women's league its own Season 1, founding class, competition history, player development, unsigned supply, coaches and movement priority. Decide club count, identities and venue sharing. Validate match behavior with the selected engine and independently generated population. Rehearse simultaneous matchdays, conflicting venue requests, one blocked league, isolated recovery and independent Registry views. A side event can [reuse eligible players](PLAYER_DATABASE_ARCHITECTURE.md) without copying them into a new population.

## Cup competition

Rehearse an unrestricted draw across divisions. A 30-club example has two byes and 29 games across five rounds. Preserve draw evidence, home allocation and advancement from accepted results only. Decide registration deadlines, whether a transferred player can represent two clubs, suspension service and how rounds coexist with movement. Recheck both adjacent starts after delays. A correction must flag dependent ties before play continues. Keep cup records distinct from league credits.

## Regional pyramid

After the national ladder reaches VII, test the proposed four-club Division VIII (River Styx) and NE, NW, SE and SW divisions from IX. Model four regional champions entering VIII, its winner moving to VII, and the other three plus VII's bottom club returning to their own regions. Exercise uneven returns, cascading movement, variable sizes and schedules for three, five and six clubs. Reconcile all memberships, valid rest and regional balance over many seasons before adopting rules.

## Club finances and recruitment

Former v3 priority 7 belongs here. Model club budgets, competing offers, player preferences and resource allocation. Separate a club’s ability to acquire a player from its coach’s willingness to change the roster. Compare against current recruitment across multiple seasons. Track failed acquisitions, roster depth, concentration of talent and the ability of promoted clubs to compete.

## Planning windows

These are discussion targets, subject to readiness and separate approval. No new event is scheduled here.

| 2027 target | Decision to revisit |
| --- | --- |
| January–March | Validate the ordinary transition and establish reliable capacity. |
| May–June | Rehearse a Signing Showcase in May and consider a June pilot. |
| July and September | Consider Divisions V–VI together, then VII after two completed seasons. |
| September–November | Consider the first open cup once the field and registration rules are settled. |
| October | Consider the women's inaugural competition after a concurrent-league rehearsal. |
| Late 2027 to January 2028 | Rehearse regional movement. January 2028 is the preferred first season, with December possible if ready. |

Use an isolated, accelerated clock to compare several seasons from the same starting records. Keep official effects disabled. Record versions, sample, exceptions, evidence and the Commissioner's decision here for each milestone.
