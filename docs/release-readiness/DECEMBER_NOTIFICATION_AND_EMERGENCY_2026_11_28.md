# December commissioner operational follow-through — November 28 Eastern

No official results, rosters, coaching, registrations, match schedules or sporting activation gates changed. Inaugural still has 37 accepted matches; v2 and discipline disabled, regular controls zero.

## Durable commissioner notification channel

Installed new private acknowledgement table and service-only RPCs. Inbox is built from persisted accepted active results, automatic tariff receipts, unresolved discretionary v2 cases, failed regular jobs, active emergency hold events, season runner completion, and committed transition transactions. No transient worker acknowledgement is the source of sporting evidence. Matchday notices are grouped once all current match jobs for the date have reached a terminal/attention state. A late accepted makeup or replacement changes the summary fingerprint; voided results disappear. An affected match that remains blocked needs independent review, not a fabricated score. Only committed movement is visible; actual daily execution is not yet installed and the current registration workflow commits calculated daily rounds together.

Stable event IDs and durable per-commissioner acknowledgement prevent duplicate unread notices across refreshes and retry. New retry budgets have distinct failure notice IDs. Acknowledgement does not resolve a discipline case, release a hold, retry the worker, or close a season. The signed-in Registry displays the inbox on every page for commissioner role only, refreshes every 30 seconds while visible and on returning to the tab, and offers optional device alerts for urgent items if supported and permission is granted. Browser delivery is not reliable when the page is closed or background-throttled, and browser permission is not proof of delivery. No external email/SMS recipient or paid service configured.

December Operations Watch is scheduled in ChatGPT, Dec 7–31, daily at 08:00 and hourly 12:00–21:00 Eastern. It checks the same notices read-only and official declaration sources, reports new/changed items, and suppresses repeats based on previous successful checks and durable acknowledgement. Polling is supplemental, not event-driven delivery or a guarantee against duplicate external notifications; the first scheduled run has not occurred. Existing inaugural completion automation was not changed.

Backend history: `20261129011647 commissioner_inbox_v1` (source migration `20261129010000_commissioner_inbox_v1.sql`). Hosted manage-matches v10 JWT-protected; regular runner v2 deployment (function version, not a new sporting engine) classifies fewer than 15 eligible players distinctly. Existing legacy runner unchanged. Read-back returned empty inbox with zero acknowledgements; anon inbox and authenticated direct ack function execution denied. Isolated regression: 130 checks incl repeated hold notices and ack, failed job retry budget identity, auth deny, actual four-match summary, completion, prior lost reply recovery; frozen v2 source unchanged. UI typecheck/build passed.

## Official declarations and makeup options

Primary official order sources for the six founding jurisdictions:
- Pennsylvania: https://www.pa.gov/agencies/pema/resources/emergency-proclamations
- Maryland: https://governor.maryland.gov/official-actions/executive-orders
- Delaware: https://governor.delaware.gov/executive-orders/
- Virginia: https://www.governor.virginia.gov/executive-actions/
- North Carolina: https://governor.nc.gov/news/executive-orders
- DC: https://mayor.dc.gov/ (official mayoral orders)

Search local/municipal/county official declarations and original text in addition to statewide pages. Verify issuing authority, legal declaration (not an ordinary weather warning), actual affected geographic scope, effective dates, expiry/rescission, and kickoff before applying the already approved emergency hold. Example: NC Executive Order 41 refers to a geographically specific Outer Banks emergency; Maryland EO 01.01.2026.19 and renewal .22 concern diesel fuel relief. A title alone cannot establish that a venue lies within the order's effective scope. The watch does not place a live hold or cancel a match automatically; it alerts for verified or ambiguous scope needing commissioner action. A signed-off fixture hold remains authoritative. Hourly source polling may miss declarations issued between checks, and a source outage is not an all-clear.

The Registry now provides a read-only makeup date preview for a held fixture. Starting from a commissioner-entered earliest permissible date, show civil Eastern dates that stay within the same administrative month, preserve current club sequence, avoid two fixtures on a day, Wednesday–Friday and Sunday–Tuesday forbidden gaps, and keep return matches in distinct weeks. Championship reserves its following series slot. Monday/Thursday suggestions are exceptions, not automatic approvals. Venue availability, declaration clearance, other competitions sharing the player pool, broader rescheduling, and formal makeup registration still require review. No scheduling mutation is performed. A true makeup must create immutable superseding fixture/date evidence while retaining original root seed and weather; it needs effective kickoff-aware history/streak and suspension service, fresh weather (not inherited original root weather), original slot projection, lease fencing, closure/transition last-date validation and correction/replay regression. Do not unhold an overdue fixture or alter immutable plan dates to fake this. If held past kickoff, continue to block until approved makeup disposition is installed. Five preview checks passed.

## Hosted concurrency qualification

A temporary token-restricted, fixed-purpose diagnostic invoked two SQL RPC requests concurrently from the actual hosted service. Initial attempt on a disabled release row correctly lacked UPDATE permission (42501); no permissions on real tables were increased. A dedicated one-row diagnostic table with the same row-lock semantics was created, isolated from sporting tables. First RPC held the row lock 3 seconds; contender got PostgreSQL 55P03 at 1050 ms while holder completed at 3141 ms. Subsequent request acquired lock, with distinct backend PID (3781215/3781216). This confirms real concurrent database sessions, lock fencing primitive and release, beyond the earlier serialized connector test. It does not prove actual regular runner claim or clock races: canonical fixture and control do not exist until final tournament closure/registration. Temporary function and table dropped, diagnostic endpoint restored to inert JWT-protected v8, temporary token removed. Production history retains temporary setup/test/cleanup migrations (20261129011753, 20261129011837, 20261129012610); no lasting diagnostic access. No fabricated official fixtures or results. Final production read-back 37 accepted results and all release gates unchanged.

## Remaining before launch

- Signed-in commissioner visual smoke; public build verification is separate. Needs actual sign-in.
- Full repeat-safe external event-driven push when Registry closed is not yet installed; use durable inbox and activated December watch as interim.
- Implement and qualify actual immutable makeup scheduling and verified declaration-to-hold automation if desired; no regular result is fabricated if emergency arrives before that.
- Verify actual registered regular runner clock, concurrent claim/retry and first matchday once real December tournament predecessor is closed. No activation by date alone.
- Keep ordinary recruitment separately gated pending qualification of true daily rounds and contextual evaluation. Per-match cost optimization remains first post-preparation priority.
