# Century v3 development roadmap

Agreed review order · December 20, 2026

Start with the two questions raised by December match evidence. Establish how often players change and how often officials intervene before adding new influences on energy, tactics or player behavior. The order sets review priorities. Each mechanic remains a candidate pending evidence and a separate adoption decision.

| Priority | Review | Status | First deliverable |
| --- | --- | --- | --- |
| 1 | Fatigue and substitutions | Baseline available | Shift and substitution analysis |
| 2 | Fouls and discipline | [Open issue #26](https://github.com/Golfhaus/CenturyLeague/issues/26) | Foul and penalty audit |
| 3 | Travel, recovery and sharpness | Deferred from v2 | Workload report |
| 4 | Coaching evolution and scouting | [Design proposed](COACH_EXPERIMENTATION_V3.md) | Coaching behavior rehearsal |
| 5 | Chemistry and leadership | Deferred from v2 | Player relationship analysis |
| 6 | Composure, momentum, expectations and significance | Deferred from v2 | Pressure and confidence comparison |
| 7 | Club finances and recruitment | Deferred | Multi-season recruitment study |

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

## 7. Club finances and recruitment

Model club budgets, competing offers, player preferences and resource allocation. Separate a club’s ability to acquire a player from its coach’s willingness to change the roster. Compare against current recruitment across multiple seasons. Track failed acquisitions, roster depth, concentration of talent and the ability of promoted clubs to compete.

## Recording decisions

Update the status table as reviews progress. For each priority, link the study or issue, record the engine version and sample, compare with the baseline using matched seeds where applicable, and summarize side effects. Record the decision, date and rationale here, including decisions to retain current behavior or defer an idea. Track release approval separately.
