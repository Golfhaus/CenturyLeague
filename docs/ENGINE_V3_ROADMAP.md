# Century v3 development roadmap

Agreed review order · December 20, 2026 · infrastructure priority added December 22, 2026

Start with the two questions raised by December match evidence. Establish how often players change and how often officials intervene before adding new influences on energy, tactics or player behavior. The numbered gameplay priorities set the review order. Priority 0 is a parallel infrastructure prerequisite and does not displace the first two evidence reviews. Each mechanic remains a candidate pending evidence and a separate adoption decision.

| Priority | Review | Status | First deliverable |
| --- | --- | --- | --- |
| 0 (parallel) | Verified operational checkpoints and bounded journal replay | Proposed, high priority | Checkpoint and full-history parity qualification |
| 1 | Fatigue and substitutions | Baseline available | Shift and substitution analysis |
| 2 | Fouls and discipline | [Open issue #26](https://github.com/Golfhaus/CenturyLeague/issues/26) | Foul and penalty audit |
| 3 | Travel, recovery and sharpness | Deferred from v2 | Workload report |
| 4 | Coaching evolution and scouting | [Design proposed](COACH_EXPERIMENTATION_V3.md) | Coaching behavior rehearsal |
| 5 | Chemistry and leadership | Deferred from v2 | Player relationship analysis |
| 6 | Composure, momentum, expectations and significance | Exhibition behavior added Dec 22, 2026 | Pressure, confidence and exhibition comparison |
| 7 | Club finances and recruitment | Deferred | Multi-season recruitment study |

## 0. Verified operational checkpoints and bounded journal replay

**Commissioner request · December 22, 2026 · proposed for v3 infrastructure review.** Prioritize this in parallel with gameplay research and complete qualification before expanding match volume. The December 22 runner incident demonstrated the cost of repeated competition-wide reads; the fixture-scoped read fix ([PR #31](https://github.com/Golfhaus/CenturyLeague/pull/31)) reduced the read payload by approximately 83%, but still verifies the complete operations journal for each read.

- Maintain a versioned, verified checkpoint of current competitive state, bound to its journal revision and integrity hash. Apply only subsequent journal entries during normal processing; keep the entire authoritative journal and retained match evidence available for audit and recovery.
- Preserve eligibility, injuries, suspensions, streaks, unresolved reviews, accepted results, and correction/replacement semantics across competitions and monthly seasons. Never change sporting rules, pinned inputs or recorded outcomes to improve performance.
- Qualify exact state and outcome parity against full-history replay, including historical corrections, supersessions, duplicate or lost acknowledgments, concurrent acceptance, corrupt or stale checkpoints, recovery from the full journal, and season transitions. Fail safely if a checkpoint cannot be verified.
- Measure CPU time, database and transport load, storage growth, and operating cost as journal history grows. Test the long-term target of 16–20 matches per day within the $5 monthly operating budget, without claiming that target is achieved until measured.

Treat this as a separately gated reliability and capacity release, not a v3 gameplay mechanic or permission to deploy. Retain the existing full-history path as a verified fallback. Review evidence and authorize adoption separately.

## 1. Fatigue and substitutions

**Keep unlimited substitutions.** The December sample had a median active stint of 4 minutes 22 seconds. Determine why coaches call players off and how much time players spend moving to and from the interchange gate.

- Separate baseline energy loss from sprinting, tackling, running and low-activity periods. Measure recovery on the bench and energy at departure.
- Compare individual and grouped changes, travel time, temporary gaps on the field and differences in coaching rotation preferences.
- Test lower baseline fatigue, activity-based fatigue and interchange costs separately. Compare shift distributions, substitutions per team and late-match performance. Use the observed shift length as a baseline, with no preset substitution quota.

## 2. Fouls and discipline

The 32 December league matches completed through December 19 produced 61 fouls and 10 short-handed penalties, including four two-minute and six five-minute assessments. Five matches had no fouls. This sample excludes two tournament matches played in December.

- Reconcile contact opportunities, foul calls, advantage, free kicks and penalties. Measure calls per match, playing hour and relevant contact.
- Evaluate ordinary foul frequency separately from the likelihood and severity of a penalty once a foul occurs.
- Review illegal tackles, obstruction, late or blindside contact, sling or dump tackles, head charging, striking, elbowing, retaliation and off-ball misconduct. Identify which require new events, how player traits affect them and what disciplinary consequences fit each.
- Compare stoppages, scoring, short-handed minutes and suspensions. Keep the Registry’s short-term description work separate from generating new incidents.

## 3. Travel, recovery and sharpness

Use the fatigue findings from priority 1 to distinguish accumulated workload from energy spent during a match. Report travel, time between starts, recent minutes and player availability first. Check for overlap with existing travel effects. Then evaluate a capped adjustment to starting energy for incomplete recovery and a lineup tie-break for match sharpness. Compare rested regulars, heavily used players and returning reserves.

## 4. Coaching evolution and scouting

Follow the [Willingness to Experiment design](COACH_EXPERIMENTATION_V3.md). Compare first-time promotion with repeated movement across the same divisional boundary. Examine how coaching identity and experience affect recruitment, personnel choices, tactics and halftime changes.

Start scouting with a tie-break between otherwise comparable tactical choices using evidence available before kickoff. Test imperfect learning, unsuccessful experiments, costs of change and opponent counterstrategies. Over 6-, 12- and 24-month rehearsals, track tactical diversity, coaching changes in approach, championship retention and competitive balance. Coaches should learn without converging on a single dominant strategy.

## 5. Chemistry and leadership

Measure pair familiarity through shared playing time and coordinated actions. Control for individual ability and selection frequency before testing a chemistry effect. Separately test whether leaders shorten the time teammates need to adjust after tactical changes. Check whether either mechanism disproportionately rewards established lineups or discourages rotation.

## 6. Composure, momentum, expectations and significance

Establish how much existing confidence and frustration already explain. Test each proposed influence separately before combining them.

| Candidate | First question |
| --- | --- |
| Composure | Does pressure affect a specific action, and can team patterns emerge from individual traits? |
| Momentum | Does a brief response to a recent event add anything beyond existing streak effects? |
| Expectations | Should performance against pre-match expectations alter confidence or frustration? |
| Match significance | Should promotion, relegation or championship stakes change late tactical risk? |

Compare close finishes with ordinary situations at similar score margins and playing time. Check for double counting and runaway feedback. A short streak of narrow wins alone is insufficient evidence of composure.

### 6A. Exhibition player behavior

**Commissioner request · December 22, 2026.** In exhibitions, players should generally conserve effort and take fewer risks with their own safety and that of opponents than in league or cup play. Expect fewer injuries and fewer penalties for dangerous conduct over many matches. Individual incidents remain possible.

- Use the declared fixture type from the start. An officially recorded exhibition still qualifies. A low-stakes league fixture remains competitive. Preserve competitive behavior for legacy inputs without an explicit exhibition designation.
- Model choices before outcomes. A player might contain an opponent instead of committing to a marginal tackle, pull out of a dangerous aerial contest or skip a low-value recovery sprint. Preserve skill and the desire to win. Let reduced exposure and contact intensity affect both participants. Avoid a second blanket reduction to injuries or penalties.
- Vary restraint by personality. Calm, disciplined players should adjust more than impulsive players, who may revert toward their competitive behavior after provocation. Test discipline and composure as separate predictors of the change from each player’s own baseline. Check for overlap with existing discipline and frustration effects. Keep team defensive aggression separate from individual temperament and durability separate from willingness to risk injury.
- Apply the same rules and sanctions for the same conduct. Exhibition penalties apply in the match and do not carry into other competitions. Exhibitions neither enforce nor serve competitive suspensions.

**Commissioner decision · December 22, 2026 · implementation pending.** Replace the exhibition injury reset. Injuries in accepted in-universe exhibitions follow the player across all fixtures until recovery under the [availability policy](COMPETITION_POLICY_V1.md). Check existing injuries before exhibition selection too. Keep simulation mode independent of fixture type. A test of any fixture occurs outside the league world and leaves no persistent match, player, club or competition changes.

**Acceptance checks.** Injure a player in an exhibition, verify exclusion from a cup, league and exhibition fixture before recovery, then verify eligibility on the recovery date. Confirm an acceptance retry records the injury only once. Verify exhibition penalties leave competitive discipline unchanged. Repeat in test mode and compare all in-universe state before and after for equality.

**Additional scenarios to evaluate.** A reserve seeking selection may run harder while still avoiding dangerous contact. Test coach instructions, planned rotation, fatigue, rivalry, provocation and close finishes separately. Check whether late urgency narrows the difference without routinely erasing it. Keep accidental injuries and ordinary technical fouls possible.

**Validation.** During priorities 1 and 2, capture effort, substitutions, contact opportunities and incident types for comparison. At priority 6, pair exhibitions with league and cup runs using the same squads, tactics, conditions and seeds. Compare within-player changes across temperament groups. Track high-risk attempts per opportunity, exertion, injuries to each participant per player-hour and per contest, and safety-related penalties per match and per contact. Until incident types are available, report penalty durations separately and flag the limits of that proxy.

Check scoring, match length, competitiveness and rotation for unintended changes. Use uncertainty intervals for rare incidents and verify identical competitive replays with the exhibition feature enabled and disabled. Record findings before selecting coefficients or approving release.

### 6B. Unsigned player showcases

**Commissioner request · December 22, 2026 · proposed for study.** Model in-universe exhibitions between temporary teams of unsigned players seeking club roster spots. Temporary selection leaves players unsigned. Use the showcase purpose to signal a personal opportunity. Unsigned status alone should not make every exhibition a tryout.

Separate the effort a player invests in being seen from the danger they accept. A player might sprint to offer a passing option, make a recovery run or track an opponent, yet stay down for the loose ball when a ball-up jump would risk a collision. Compare a controlled defensive approach with a dangerous tackle. Preserve skill ratings, normal fatigue costs and the injury and discipline rules in 6A.

Evaluate how personality affects the response. Some players may showcase judgment through positioning, distribution and restraint. Others may force shots or overextend themselves under selection pressure. Allow a strong performance in a defensive or supporting role to be visible to scouts. Review how recruitment interprets this evidence under priority 7, without guaranteeing offers or rewarding raw action counts.

**Validation.** Compare the same unsigned players on identical temporary teams in an ordinary exhibition and a showcase using matched seeds, minutes where feasible and equal familiarity. Use a competitive simulation as a separate safety reference. Measure effort per playing minute, dangerous tackles and risky jumps per opportunity, fatigue, injuries and role-specific contributions. Check whether effort can approach competitive levels while dangerous choices remain less frequent. Track contact exposure separately because greater activity can create more opportunities for injury. Verify that temporary teams leave club contracts unchanged and test runs leave no in-universe effects.

## 7. Club finances and recruitment

Model club budgets, competing offers, player preferences and resource allocation. Separate a club’s ability to acquire a player from its coach’s willingness to change the roster. Compare against current recruitment across multiple seasons. Track failed acquisitions, roster depth, concentration of talent and the ability of promoted clubs to compete.

## Recording decisions

Update the status table as reviews progress. For each priority, link the study or issue, record the engine version and sample, compare with the baseline using matched seeds where applicable, and summarize side effects. Record the decision, date and rationale here, including decisions to retain current behavior or defer an idea. Track release approval separately.
