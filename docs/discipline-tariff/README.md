# Interim v2 post-match discipline tariff — candidate

**Status: approved interim v2 tariff; implementation and integration qualified in development, November 28, 2026.** No production sanction, roster, result, engine or release setting changed; the inaugural tournament continues under its original manual discipline workflow. Formal master rulebook consolidation remains separate.

## In-match penalties (unchanged)

The existing engine assigns ordinary free kicks (including play-on advantage), 120-playing-second standard short-handed penalties, and 300-playing-second serious short-handed penalties with score-allowed free kick/advantage. Penalty begins at the next applicable ball-up, runs on playing time, does not expire when a score occurs, and concurrent service cannot reduce the field below 12 players. The master rulebook leaves duration to league policy; the commissioner approved the existing two/five-minute durations for formalization in the league rulebook consolidation. No change in penalty probabilities. A short-handed penalty alone does not create a league ban.

## Approved interim post-match tariff

Only existing engine referrals are eligible. Ordinary one or two fouls without a serious flag are handled in the match; there is no standalone automatic suspension based on individual ordinary free kicks or timed penalties. One case per offender per accepted match is classified using its actual accepted foul events, not descriptive invented offense names.

| Condition, in order of precedence | Resolution |
|---|---|
| Earlier referred incident unresolved within recent window | Commissioner review, suggested 0–3 matches |
| Two or more serious fouls, or a serious foul combined with at least three total fouls in one match | Commissioner review, suggested 2–3 matches |
| New referral after a confirmed suspension in recent window | Commissioner review, suggested 2–3 if serious; 1–2 otherwise |
| Serious foul following a recent recorded warning | Commissioner review, suggested 1–2 |
| Five or more ordinary fouls in one match | Commissioner review, suggested 0–2 |
| Single serious foul with no above circumstance | Automatic one-match suspension |
| Three/four ordinary fouls and prior recorded warning | Automatic one-match suspension |
| Three/four ordinary fouls without prior warning | Formal recorded warning, zero-match disposition |

Suggested review ranges are advisory; existing commissioner range remains zero to 20 matches with reason. A dismissal is not a warning. The explicit policy warning reason is versioned and retained in the existing zero-match audit disposition. No claim that an engine-classified serious foul is a punch, elbow, retaliation, injury-causing event or any other named infraction. Do not infer causality from a coincident injury. The v3 event taxonomy may support more granular sanction categories.

## Repeat history and service

Use the six previous eligible rostered official competitive matches for the player with accepted results, ordered by journal sequence, as of the current match. Do not count missed matches due to suspension or injury (including missed eligibility while unsigned). History follows player ID across roster transfers and monthly seasons. Include existing confirmed positive sanctions, not retrospectively invented sanctions. Only a recorded candidate warning counts as that warning. Voided/pending/exhibition sources, future evidence and dismissed cases cannot create prior sanctions. Earlier unresolved eligible incidents escalate to commissioner; do not invent a decision. This is a short rolling history, not a lifetime stigma; the previous six eligible matches fall out naturally. Do not count matches while serving a ban toward this window. Existing accepted-match suspension service rules unchanged (one active ban per eligible service match, no exhibitions).

No new retrospective suspension or automatic escalation of isolated ordinary timed penalties. For comparison, across the 253 retained December–April matches there were 61 standard timed assessments, one instance of a second within a trailing six eligible matches and zero crossings of three, considering rehearsal-period history only. A separate accumulation regime would need an approved threshold, evidence consumption and a new case-generation adapter. Defer unless observed usage warrants it.

## Shadow rehearsal and validation

The candidate evaluates all active accepted December v2 results and four contextual future seasons (actual copied population, 253 simulated matches), with 36 actual inaugural accepted matches as prior evidence and their original confirmed dispositions. It walks the retained accepted foul events in sequence and projects candidate dispositions for prior-history calculations; commissioner cases remain unresolved, with no invented decision. The original match eligibility is unchanged, so this measures potential review workload, not the outcome of a future season in which projected bans affect lineups.

| Outgoing season | Matches | Fouls | Referrals | Automatic one-match bans | Commissioner reviews |
|---|---:|---:|---:|---:|---:|
| December | 50 | 115 | 13 | 12 | 1 |
| January | 51 | 103 | 8 | 7 | 1 |
| February | 51 | 102 | 16 | 12 | 4 |
| March | 51 | 91 | 7 | 7 | 0 |
| April | 50 | 108 | 15 | 14 | 1 |
| Total | 253 | 519 | 59 | 52 | 7 |

52/59 (88.1%) referred cases would be routine, 7/59 reviewed manually. Six reviews are for recent prior suspensions; one is for an unresolved earlier referral. No repeated-ordinary-only referrals in this sample, hence zero formal warnings; synthetic tests cover this branch. The existing ordinary/serious event distinctions are retained. All 253 proposal and envelope hashes checked; original journal hash unchanged. An isolated historical prefix confirms a proposed one-match ban can be recorded through the existing audited operation and exact retry does not duplicate it. Synthetic tests cover first/repeat warnings, serious/multiple serious, extreme accumulation, voided/missing/future/unavailable evidence, expiry, dismissals and retry. Typecheck and original v2 source mirror check passed.

## Registry and scheduled runner integration

Migration `20261128120000_v2_discipline_tariff_integration.sql` adds a separate disabled-by-default `discipline_enabled` release setting to the existing v2 pool release record. When a new ordinary v2 divisional competition is registered with the setting approved and enabled, its immutable definition pins `century-discipline-v2-interim-v1`. Previously registered competitions, the inaugural tournament, legacy v1, exhibitions and rehearsal streams keep their original manual workflow. Changing the release setting does not retroactively change a registered competition's pinned policy.

The acceptance transaction already serializes on the category journal row. After appending the accepted event and advancing the head, but **before committing**, it derives all tariff cases from the canonical stored proposal, accepted active history and recorded prior decisions. It inserts one immutable tariff receipt per case and appends each automatic warning/suspension to the same eligibility journal using a deterministic case-specific event identity. The manual and scheduled acceptance paths share this transaction; the runner's RPC allowlist remains unchanged and still cannot make discretionary commissioner decisions. A lost acceptance response recovers the original accepted source with its decisions already present; a failed receipt write rolls back the entire acceptance. A zero-match formal warning is distinct from ordinary dismissal via its versioned reason. The TypeScript evaluator and SQL tariff mirror are parity-tested.

The Registry's official competition panel lists all active tariff receipts, names, dates, decisions, reasons and recent history. Exceptional referrals show advisory ranges; the commissioner may impose a different sanction or dismiss, with reason. A pending exceptional case still blocks the affected player's future fixtures using the existing review gate. Voiding a result removes its active sanction from the eligibility projection (history retained); a replacement result's disciplinary case always receives commissioner review because retrospective automatic sanctions are not appropriate after corrections. Existing downstream correction reviews remain unchanged.

**Deployment:** apply migration only under the December release authorization, enable the separate tariff setting before registering the December ordinary competition, verify the pinned definition and actual hosted runtime, and leave the inaugural result path untouched. The implementation here does not enable any live gate or apply any official sanction. No gameplay coefficients, engine mirror, match seeds or historical accepted outcomes changed.

### Final development qualification

The [integration verification](integration-verification.json) records 96 standard runner checks, 116 stress-runner checks and 56 gate-disabled/legacy official checks; the pure tariff retains its 19 checks. The fixed neutral synthetic schedule produced no referrals, so a separate predeclared fictional low-discipline stress roster exercised the actual integrated automatic-suspension branch (two real simulated one-match suspensions). No official or scientific rehearsal seed or gameplay coefficient changed. Lost replies recovered a committed ban, the next fixture excluded the player, exact acceptance retry created no duplicate, correction removed the active sanction, the same-seed replacement required manual review and blocked the affected fixture, and commissioner resolution cleared the block. An injected receipt-storage error rolled the whole acceptance back before successful retry. TS/SQL parity cases cover warnings and repeat-warning escalation; those rare cases did not occur in the real-match stress sample. All tests used disposable databases, not hosted infrastructure; hosted release qualification remains separate. Registry typecheck/build and unchanged v2 engine mirror passed.
