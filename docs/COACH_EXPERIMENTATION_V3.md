# v3 planning note — coach willingness to experiment and divisional history

**Status:** Design proposed by the commissioner November 27, 2026; deferred from gameplay v2. Not an adopted league rule, numerical coefficient, profile migration or release approval. The current recruitment candidate and qualified halftime policy remain unchanged.

## Motivation

A club promoted for the first time may rationally reward the roster that earned promotion and give it a chance in the higher division. A coach whose club repeatedly rises and falls across the same divisional boundary has stronger evidence that its current approach is adequate at the lower level but insufficient to consolidate at the higher level. That should influence recruitment urgency and the coach's willingness to reconsider familiar personnel and tactics, not compel a fixed number of player moves.

This already occurs in the isolated contextual rehearsal. December through April movement sequences include Hagerstown Albion (promotion, relegation, promotion, relegation, promotion), Lancaster Red Rose (promotion, relegation, promotion, relegation, no change), and Erie City Rovers (no change, relegation, promotion, relegation, promotion). These are simulated histories, not official league results.

## Proposed coach trait

Add a stable, versioned coach-profile characteristic **Willingness to Experiment** (working name; scale and distribution to be determined). It measures readiness to try unfamiliar choices in response to evidence, not tactical ability, ambition, aggression, intelligence, or a direct performance modifier. Keep the ten existing tactical preferences and the coach's underlying recruitment preferences intact. Avoid assuming that open-minded coaches always win or that conservative coaches always make poor decisions.

| Context | Lower willingness | Higher willingness |
|---|---|---|
| First promotion | Prioritize incumbent continuity; targeted upgrades where justified | Try a few targeted alternatives without abandoning a successful core |
| Repeated promotion/relegation across same boundary | Give continuity greater weight; require stronger evidence before changing | More actively search for position-specific upgrades and alternative roles |
| Stable successful roster | Stay with effective choices | Still retain effective choices when no improvement is supported |
| Halftime with credible contradictory evidence | Require a stronger supported case to depart from original tactics | More readily choose an admissible modest change |
| Halftime with weak/no evidence or unsafe workload | Hold or choose another admissible option | Hold or choose another admissible option; never bypass safety/feasibility checks |

## Division-history signal (distinct from personality)

Derive the recent sequence from canonical finalized season movement and coach/team tenure, not raw standings or simulations. Track the actual boundary crossed and distinguish a one-off relegation from a repeated failure to consolidate. An initial promotion is not itself a failure. A second promotion after a prompt return below the same boundary, and especially subsequent reversals, supplies increasing evidence; the signal should decay after consolidation or a meaningful change in circumstances. A coach change resets coach-specific learning while preserving appropriate club history; avoid attributing the predecessor's personal choices to the successor. Missing or incomplete history is neutral.

A future candidate could use a bounded combination of history pressure, coach willingness, evidence of role-specific weakness and destination division demands to adjust the *perceived benefit required for a change*, not override the free-agent priority order, 35-player roster guarantee, bilateral exchange approval, movement dates or other approved rules. No compulsory rebuild, transfer quota, automatic relegation penalty, blanket roster quality bonus or coach dismissal.

## Version boundary and validation

The Registry stores original full coach profiles, but the canonical match-team snapshot currently pins name and ten tactics. Recruitment context currently contains only relative finish, the latest movement and role need; no durable repeat-boundary history. The present halftime engine uses score deficit, observed evidence, graded tactical-change costs, and fixed adoption thresholds. Making experimentation a shared executable trait would change match inputs, source identity and decision behavior; it would require preserving historical replays, profile/version binding and a new holistic evaluation. It is not a small safe v2 gameplay patch.

A recruitment-only repeat-boundary history prototype could be tested separately without changing the v2 match engine, provided it is explicitly versioned, uses prior accepted/finalized history as of the movement window, has a neutral missing-data case and is evaluated through a fresh sequential rehearsal. Prefer to finish the current v2/ordinary recruitment qualification without adding a new untested dimension; consider the complete trait in v3.

Future qualification should test first promotion, repeated same-boundary oscillation, sustained higher-division survival, success, a coach change, missing history and different competition formats. For halftime, compare low/neutral/high willingness with matched seeds and differing deficits, quality and tactical contexts; neutral should reproduce the unmodified version, and Hold remains a valid decision. Do not alter physical workload, evidence admissibility or safety vetoes merely because a coach is experimental. Audit adoption rates, decision magnitude, competitive outcomes and potential unintended advantage over conservative coaches. Test recruitment and halftime individually, then together before release.

## Evolving strategies without a dominant equilibrium (commissioner direction)

Long-term coaching evolution is desirable; a universal optimal setup or progressively unbeatable champion is not. The simulation should support legitimate dynasties without guaranteeing them. Treat tactical evolution as local, evidence-based learning under uncertainty, not an optimizer with access to engine internals or counterfactual match outcomes. Coaches see their own real match evidence, available information about opponents, roster capabilities and prior decisions. They can discover different effective approaches, misunderstand short samples, or decide to retain a successful strategy. Avoid a universal imitation rule that simply copies the champion.

- Distinguish relatively stable personality and footballing philosophy from mutable tactical choices; allow a coach's strategy to evolve gradually, with costs and evidence-dependent reversals rather than wholesale monthly rewrites.
- Preserve trade-offs between tactics (e.g., aggressive pressure versus workload and exposure; direct aerial play versus possession and roster fit). Effectiveness should depend on players, opposition, conditions and execution, with credible counter-strategies. Changing an approach should not grant a direct proficiency/win bonus.
- Use bounded recent evidence and shrink small samples; avoid permanent cumulative bonuses from past wins or championship retention. Success can justify continuity, but it is not evidence that every component of a setup is optimal. Repeated failure to consolidate can motivate exploration without making relegation an automatic rebuild.
- Do not deliberately force championship turnover or randomize winners to satisfy a diversity target. If testing reveals a setup dominates across contexts, investigate the gameplay mechanism and its trade-offs rather than imposing an artificial title-retention penalty.

### Longitudinal qualification

Before enabling strategy evolution, run fixed-seed multi-season rehearsals with diverse initial coaches, roster strengths and opposing tactics; include equal-quality controls, copied league populations, different conditions and independent confirmation samples. Compare to fixed-strategy controls. Monitor:

| Indicator | What to investigate |
|---|---|
| Tactical distributions and pairwise profile distances | Persistent collapse toward one narrow configuration, not ordinary clustering around useful tactics |
| Head-to-head and cross-context strategy performance | A strategy or small family consistently winning against diverse opponents and roster profiles, particularly on matched-quality teams |
| Champion retention, streak lengths, title concentration | Increases unexplained by roster quality and matchup evidence; legitimate strong clubs may repeat |
| Evolution of coach choices and roster compatibility | Whether changes are evidence-driven, varied, sustainable and sometimes unsuccessful |
| Response by challengers and promoted clubs | Whether credible counterplay and adaptation remain available |
| Long-horizon competitive balance | Whether advantage compounds indefinitely as coaches learn, even after controlling for player development and recruitment |

Evaluate multiple horizons (e.g., six, twelve and twenty-four monthly seasons) and compare matched starting conditions; assess uncertainty and predeclare review criteria before running. Do not set a mandatory title rotation, target exact tactical differences, guarantee any coach's success, or alter historical outcomes. Reassess trends periodically as actual seasons accumulate. Version and retain the historical coach strategy used in each match and transition, so ongoing evolution never rewrites past inputs or results.
