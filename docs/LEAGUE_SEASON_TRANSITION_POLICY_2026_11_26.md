# Century League — season transition and player movement policy v1

Approved policy decisions, November 26, 2026. Applies to the inaugural-to-December transition and subsequent Century League monthly seasons. Consolidation into the master league rulebook and Registry implementation are separate steps. Other competitions may adopt different, independently versioned rules.

## 1. Season transition

The outgoing competition must finish and official results be finalized before its standings, divisional movement, or roster transition are finalized. Apply all promotion and relegation decisions together under the applicable competition policy. Clubs retain their identities, coaches, and rosters across division changes; movement between divisions does not trigger a draft.

For an ordinary monthly transition, process in this order:

1. Close the outgoing competition, finalize standings and applicable division movements.
2. Run one monthly player development checkpoint, including retirement processing, for the relevant active player pool, including unsigned players.
3. At quarterly entry windows only, evaluate unsigned-player attrition, record exits, determine the incoming class size under the player-pool lifecycle policy, and generate that class.
4. Open the player movement window and conduct daily recruitment rounds and permitted exchanges.
5. Fill all remaining roster vacancies, close the window, and register the next season's rosters and player-rating snapshots.

The movement window extends from the calendar day after the **last match of the entire outgoing season** through the day before the start of the next season, inclusive. It does not open early for an individual club whose matches end first. The next season's start is the configured season start, not necessarily its first matchday. Development and quarterly preparation must be available when the window opens; record the effective next-season state once, rather than applying a second monthly checkpoint at the calendar boundary. If finalization is delayed, retain the actual closing and registration dates and flag conflicts for administrative resolution.

Monthly player development continues under the existing model v1.1, whose annual calibration is converted to monthly expected movement, variance and hazards. Keep historical player identities, ratings, transactions and match records; never rewrite historical match inputs. Retired players and players who exit the pool without retiring remain distinct historical statuses.

## 2. Special inaugural transition: November–December 2026

- No player acquisitions, releases, trades or retirements take effect between the inaugural tournament and the first regular season. Retirement processing is deferred until after the December season.
- No coaching movement.
- Retain the inaugural rosters intact, including injured or suspended players.
- Complete the normal monthly development advancement once, finalize inaugural placements and establish December division membership and season rosters.
- Injury recovery and suspension service continue under the existing competition availability policy.

The first ordinary player movement window follows the December 2026 regular season.

## 3. Registered rosters and continuity

Every club must begin each season with exactly **35 registered players**, including injured and suspended players. Ordinary eligibility rules govern match selection; an unavailable player does not create a permanent roster vacancy.

Roster membership carries forward automatically except for releases, transfers, retirements or permanent ineligibility. There is no compulsory roster churn and no artificial numerical turnover cap. Recruitment is motivated by the coach's assessment of players and team needs rather than an imposed number of changes. Ordinary active-pool and roster-size constraints still apply to all transactions.

A coach can release a player unconditionally during the movement window or make a release conditional on successfully signing a replacement. Conditional release and acquisition are one transaction: if the acquisition fails, the existing player stays. Erase neither the released player's history nor any outstanding availability effects.

The final recruitment day must prioritize filling every remaining vacancy. After the normal claims round, use supplementary free-agent allocations, taking account of coach preferences and the remaining priority order, until each club has 35. A lower-rated available player is preferable to an empty position. The Registry must not register an incomplete roster. If an exceptional pool shortage makes compliance impossible, flag it for resolution before registration rather than inventing a player or silently allowing a short roster.

## 4. Recruitment authority and methods

Coaches have autonomy over routine roster decisions; commissioner approval is not required for ordinary signings, releases or mutually agreed exchanges. Coaches assess player ability, tactical compatibility, roster needs, depth, versatility, development potential and recent performance according to their individual profiles. They are not required to make changes.

Free agency is the normal acquisition method. There is no recurring draft. Clubs may agree to direct player-for-player exchanges during the movement window where both coaches judge the exchange beneficial; exchanges must obey roster and player eligibility rules. No transfer fees, salaries, club budgets, contract negotiations or modeled player veto/preferences in this initial policy. Player preferences are deferred for an expanded economic and recruitment simulation.

## 5. Free-agent priority and daily claims

At the start of each ordinary movement window, establish a single league-wide priority list from final **outgoing** season placements, before applying the new divisional assignments:

1. Division IV fourth, third, second, first.
2. Division III fourth, third, second, first.
3. Division II fourth, third, second, first.
4. Division I fourth, third, second, first.
5. Championship Division runner-up, then champion.

Apply the adopted standings tiebreakers and movement-boundary draw first. Where official standings legitimately retain shared ranks, use a recorded seeded random ordering solely for free-agent priority; this does not change official standings. The list is reset at the start of each ordinary window.

Conduct one simultaneous claims round per calendar day. Coaches may submit multiple claims ranked by preference. Validate roster capacity, distinct conditional releases, player eligibility and other transaction constraints. Resolve uncontested valid claims without changing the priority list. For contested claims:

1. Identify the highest-priority club with an outstanding valid contested claim.
2. Award that club its highest-ranked outstanding contested player.
3. Move that club to the bottom of the priority list immediately, keeping the other clubs in relative order.
4. Recheck outstanding claims against the updated roster and pool, then repeat until all claims are resolved.

An awarded player cannot be acquired by another club. A failed or invalid claim does not consume priority. A club's uncontested signing or mutually agreed exchange does not consume priority. The updated priority order carries across the days of that same window. Players released in a round become available in the following day's recruitment round; no same-round release/reclaim cycle. At the closing supplementary allocation, use the remaining eligible free agents and priority order without extending the ordinary recruitment window.

## 6. Quarterly entry classes

Use the existing quarterly entry and unsigned-attrition model. Ordinary classes are named for the transition, rather than solely the incoming calendar month:

| Outgoing season | Entry class | First official playing eligibility |
|---|---|---|
| December | December–January Entry Class | January |
| March | March–April Entry Class | April |
| June | June–July Entry Class | July |
| September | September–October Entry Class | October |

New entrants become available for acquisition **when the movement window opens**, following monthly development, retirement and quarterly attrition processing. Their official playing eligibility begins in the incoming season. Existing January/April/July/October Entry Class labels are equivalent historical naming conventions. The Founding Player Pool remains a separate class.

Keep the existing target of approximately 270 free agents for the founding 18-club, 630-position ecosystem as the default population-model parameter, not a cap on valid signings or a reason to artificially remove individuals. Retain the existing probabilistic persistence and attrition model. Scope each population and lifecycle operation to its applicable competition/player pool; unrelated competitions must not cause duplicate development, retirement or recruitment.

## 7. In-season availability and exceptional replacements

Routine player movement is closed during the season. Injuries and suspensions carry across matches, seasons and transfers according to the existing competition availability and discipline policy. Injury recovery is measured in calendar days; eligible official matches count toward serving suspensions, not exhibitions. Within-match fatigue is not a persistent roster condition.

If a club exceptionally cannot field 15 eligible players, refer the circumstances to the commissioner. There is no automatic emergency signing. If individually authorized, a temporary eligible free-agent replacement can occupy an unavailable player's playing roster position while the original player retains club affiliation; the arrangement expires on the original player's return to eligibility or season end, whichever occurs first. It is an exceptional temporary registration, not an ordinary permanent transfer.

## 8. Coaching movement

Routine coaching changes are under a moratorium through the April 2027 season. May 2027 is the first season normally eligible for coaching changes, counting the inaugural tournament toward the evaluation period. The commissioner may expressly lift the moratorium earlier once an appropriate coaching dismissal and recruitment process exists. No automatic early release or routine coaching dismissal should occur without that policy. Exceptional circumstances during the moratorium are referred to the commissioner.

The permanent dismissal, hiring and evaluation model is deferred to a separate policy; coaching autonomy in player recruitment does not change the moratorium.

## 9. Registry implementation requirements

- Version transition policy, pool scope, applicable season identifiers, effective dates, class and roster snapshots. Preserve accepted historical results and pinned engine inputs.
- Store the outgoing final placements, initial and subsequent priority orders, seeded tie ordering, daily claim submissions and their dispositions, transactions (including paired conditional releases and exchanges), roster validation, monthly lifecycle and quarterly generation/exit receipts.
- Enforce exclusive player membership within the competition's applicable scope, player eligibility, no duplicate lifecycle checkpoint, exact 35-player starting rosters, movement-window dates and the founding exception. Make retries reproducible and idempotent; transactions must be atomic.
- Provide public-facing movement history and a commissioner view of the daily claims, roster completeness, priority changes and lifecycle/exception records. Routine coach decisions are autonomous; audit visibility is not a prior approval gate.
- Keep unrelated competitions and future competition formats configurable. Do not assume that every competition shares Century League's player pool, season schedule, tournament rules or acquisition policy.

This document records adopted policy, not evidence that the changes have already been implemented or deployed.
