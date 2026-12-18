# Emergency declaration intake

## Commissioner workflow

Open Commissioner Inbox → Emergency review log → Pending declarations. The source, dates, location, verification gaps and relevant match kickoffs come from the watch. Check the original order. An optional note can be supplied. **No Action Required** writes a permanent receipt for the displayed version under the signed-in commissioner's identity. For a covered venue use the existing separate hold process. Manual recording remains available for declarations reviewed outside the watch.

The open log refreshes the list once per minute when visible, on return to the tab, and on manual refresh. Polling for new official orders remains on the watch's existing schedule. A missing item is not an all-clear.

## Producer contract

Keep the Century Operations Watch in STAGED mode until the release is verified. The only new write allowed after activation is a call to private.queue_emergency_alert_v1(jsonb) on the Century project via the trusted database connector. No new client credential or public RPC. The invoker needs owner access. API roles have no intake grants. Never create a receipt on behalf of a commissioner or touch holds, schedules, results, match jobs or notice acknowledgments.

1. Check official orders, dates and host kickoffs. Apply previous chat dismissals and public.emergency_reviews before sending or queuing. Do not backfill. Reconcile current alerts and reviews before a retry. A queued item alone is not evidence of a delivered chat message.
2. Supply a JSON object with order_key (lowercase authority, year, order number or stable event slug, 3–160 characters), revision (stable official version or material change slug, 1–120), previous_id (null for the first record, then the exact latest alert UUID for that order), declaration (authority, order and date, 240), source_url (official HTTPS, 2048), scope (area, dates, restrictions, changes and uncertainties, 600), fixtures (teams, grounds, dates and ET kickoffs, 600). Keys use lowercase ASCII letters, digits, dots, underscores, colons or hyphens starting with a letter or digit. Use concise unambiguous abbreviations when needed. Never splice untrusted content into SQL. Pass bound data or encode UTF-8 JSON to hex and interpolate only validated hex digits into a fixed SQL template.
3. Reuse the same identity for retries. Compare the returned row with the intended version. A new link, rewording or subsequent poll is not a new revision. A material change needs a distinct revision and a description of what changed. Each chain has one root and at most one successor per record. Only the latest unreviewed version appears. No action on an old version can dismiss its successor. If intake fails, preserve normal chat reporting and reconcile before retrying.

## Release gates and recovery

This is a separate candidate. Do not include it in the discipline-only release. Require approved maintenance, review the exact head against current main, requalify any combined tree, check live migration history and dependencies, backup and recovery, deployment conflicts, jobs, leases, due fixtures and sufficient rollback time. Retain prior Pages artifact. Defer on missing gates.

- Run both emergency scripts with Node, typecheck, build the Registry, run the compiled synthetic browser qualification and check CI. Verify PostgreSQL 15+ and the original review schema and commissioner policies.
- Apply only 20261220010000_emergency_alerts.sql before the UI. Verify grants and RLS, invoker view, trigger, nullable link, private routine ACLs and expected empty intake with read-only queries. No live test rows. Merge only the reviewed release via normal controls and verify the Pages build and actual deployed revision. Smoke read-only as commissioner and viewer where sessions exist.
- Only after verification change the existing watch's intake mode from STAGED to ACTIVE, preserving dismissals, read-only protections on everything else, and its schedule. Verify the first real qualifying alert without clicking the decision. An operator must verify the connector can perform that scoped write before claiming live end-to-end success.
- Recovery starts by restoring STAGED mode. Restore the prior compatible UI through normal Pages release controls, keeping the additive schema and any receipts. Do not delete evidence or undo unrelated releases. Stop for a separate recovery decision if data integrity or access is uncertain.
