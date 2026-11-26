# Next gate: isolated season rehearsal

Status: the provisional 12-club rehearsal passed. The full official-input December rehearsal and release decision are pending.

Use the same candidate source `951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7`. Changes to integration plumbing must preserve the candidate's qualified full-match input/output behavior; changed gameplay requires a new candidate and evaluation.

1. Resolve the canonical intended December season/competition identifier, dated fixture program, rosters, coaches and availability/history baseline through read-only project sources. Freeze their exact bytes, identities and provenance before execution. Do not invent a schedule or reset official history to convenient values.
2. Build a local disposable state adapter. Start from the copied baseline and advance match history, eligibility, calendar recovery, suspensions and replacements using the existing accepted competitive operations. Use the existing recovery model; no new travel/recovery or other v3 mechanism. No official persistence, registration, scheduling or release flags may be called.
3. Qualify the integration with small engineering fixtures: default-off/native parity; whole-game modifiers and halftime boundary checks; deterministic same-seed replay; immutable accepted outcomes; duplicate acceptance; interruption after each persistence phase; restart/correction projection; and rejection of wrong source/competition identities. Reconcile isolated state before continuation. Fault tests are excluded from scientific/season results.
4. Freeze the complete rehearsal fixture list, exact source/configuration/seed identities, continuation rules and predeclared pass conditions before results. This is an operational accumulating-season rehearsal, not another estimate of the modifier envelope and not an opportunity to tune coefficients from winners.
5. Execute with the existing supervisor and incremental verified durable checkpoints. Audit clocks, scoring/statistics, fatigue and calendar recovery, lineups/substitutions, injuries/eligibility, suspension service and history updates. Check no future-event information enters decisions. Independently reconstruct standings, streak inputs and availability from the immutable isolated journal.
6. Separately exercise competition-scoped selection and future-match rollback in an isolated configuration. A November-entry tournament keeps its old engine even when its fixtures fall in December. Already completed results retain their original engine/configuration identities. Confirm the actual live runner's existing pins read-only before proposing integration.
7. Publish the compact rehearsal report, exact reproduction material and any failures on the authorized lab branch. Prepare a concrete immutable v2 release/configuration artifact and the intended December identifier for a separate explicit release decision. No merge, deployment or official writes are implied by branch publication.

## Wind decision · November 19, 2026

Retain the current v2 wind coefficients. Carry the existing candidate source and configuration forward to the December rehearsal.

The paired mild-wind trial tested 192 fresh seeds across four matchup setups (960 completed simulations), with mirrored wind directions. Cutting both sustained wind and gust inputs by 25% changed the average absolute score-margin swing versus calm from 24.9 to 24.2 points. The paired change was −0.7 points (95% interval −2.7 to +1.3). Swings of at least 30 points went from 34.6% to 33.3%. The Roanoke–Norfolk average increased from 21.5 to 23.0 points, and the contrasting-style tests did not show a consistent gain for the kick-heavy side. These results support retaining the current setting for this candidate. The trial covers only mild, dry conditions. [Trial report and compact results](https://chatgpt.com/library?file_id=libfile_fde3_f-67303fa55a688191bb3e108ebf8e5c38_4890e12d00c88191a3c2b48c19f945a4&account_id=personal).

The November 19 read-only registry check found no registered December season or dated fixtures. The inaugural tournament had 32 accepted results and remained pinned to `0.2.0-availability-candidate`, source `c221b03cd89fb52ea13294a6686e47f9ded99a08f77b0c520fe5498657f58bc5`. The next rehearsal input is the official December fixture program and its opening roster and availability snapshot, following the division assignments.

## Provisional rehearsal and recovery archive

The 12-club rehearsal in Divisions Two through Four completed 36 fixtures on each engine. The isolated restart recovered the saved round-four proposals. Independent checks reconciled standings, streaks, player eligibility, injury recovery, and suspension service. The full December rehearsal awaits the official 18-club inputs listed above.

The recovery archive contains the pinned source tree, the frozen opening inputs, all 36 paired proposal files with full match events, 36 acceptance checkpoints, the compact results and scripts, and the wind trial bundle. A restore test built the extracted source and reproduced both results for the first rehearsal fixture exactly. [Century_December_Rollout_Recovery.zip](https://chatgpt.com/library?file_id=libfile_fde3_f-371b259ac11c8191b910c36ca0880dea_4890e12d00c88191a3c2b48c19f945a4&account_id=personal). Archive SHA-256 `5911ca076ded0261c100355f1a7afafabfa61f0338174e292b37f458f806379d`.

The proposed +/-10 and +/-15 mean-effect references remain disclosed review references; this preparation does not adopt new release margins. The previous completed real-club study is available only as its recovered verified summary, and that evidence limitation must remain in release review.

## Operational match conditions · November 26, 2026

The commissioner approved the [match conditions policy](V2_MATCH_CONDITIONS_POLICY_2026_11_26.md) and clarified the [best-of-three championship format](LEAGUE_STANDINGS_AND_PROMOTION_POLICY_2026_11_26.md). The [isolated match conditions adapter](../experiments/match-conditions/README.md) prepares and retains forecast/fallback weather, resolves accepted-only streaks, assigns actual host and persistent per-ID thermal tolerances, and produces the unchanged v2 candidate's exact input. Its [engineering qualification](verification/match-conditions-2026-11-26.json) uses mocked provider responses, two fully audited full-stack matches with exact replays and all nine championship-series result prefixes; the protected source fingerprint remains unchanged. This is neither new scientific calibration nor a full December rehearsal. Production weather connectivity, venue metadata and archives, authoritative history/availability projection and Registry scheduling/persistence still require integration with the actual December competition. No official engine or runner activation is implied.

## Founding venues and actual archives · November 26, 2026

The 18 approved provisional fictional venue anchors, proposed bearings, additive versioned Registry migration and five complete ERA5 historical years are recorded in [venue readiness](venues/README.md). All 90 archive files and 788,832 hourly vectors verified; a live forecast connectivity probe succeeded. These records are prepared for the official-input rehearsal, not loaded into production. The actual December competition, fixture program, roster/history/availability snapshot and scheduled-runner storage integration remain pending; no tournament state or frozen engine source changed.

## Regular-season competition management · November 26, 2026

The [versioned regular-season format and management stage](season-management/README.md) prepares home-and-away fixtures, championship conditional slots, accepted-only standings/credits/tiebreakers and immutable simultaneous movement decisions. Its proposed December calendar remains subject to review, and the actual opening membership must originate from the completed, closed inaugural. The candidate is not activated; official registration/materialization, December roster and history inputs, and full rehearsal are still outstanding. The format layer is distinct from gameplay and supports other versioned group/series configurations.

### Calendar correction — November 26

The original October 14 Century League Divisions workbook governs recurring league play, not the six-date isolated rehearsal. The [regular-season calendar policy](season-management/README.md#draft-december-calendar) now reproduces all 51 workbook slots, Tuesday/Wednesday and Friday/Saturday/Sunday, with explicit turnaround and rematch checks. December starts Tuesday December 8 and includes the normal Friday December 25 slot unless an exception is approved. No official fixtures were registered.
