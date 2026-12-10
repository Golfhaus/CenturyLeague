# Amendment 1.2C - Deployment timing and maintenance policy

Effective upon Eric's approval on 9 December 2026 (America/New_York). Supplements T6.6 and Amendment 1.2B. This supplies the default maintenance timing for an approved change; it does not approve any particular unapproved change.

## C1. Changes assigned to the overnight window
Every approved production modification to the game engine, and every approved Registry modification with potential to affect database access, shall automatically be scheduled to begin at 01:00 Eastern Time on the next calendar day. Database-access changes include schema, migrations, queries, RPCs, authentication, authorization, grants, row-level security and access-affecting backend or client behavior. The same rule applies to a mixed release containing any such change.

## C2. Date, time zone and scheduling
Use America/New_York, observing daylight saving time. The approval date in that time zone determines the next calendar day; this means the following local date, not 24 hours later or the next available 01:00 on the approval date. In a repeated 01:00 hour on daylight-saving fall-back, use the later occurrence. Approval includes authorization to create the one-time adoption task at this default time without asking separately about timing. Confirm that the task was actually saved and report its scheduled date/time; a written intention is not a schedule. An explicitly approved alternative date/time takes precedence.

## C3. Changes eligible for immediate implementation
Approved Registry changes that are primarily visual, such as resizing Competition-tab columns, or whose rollback risk is negligible may be implemented immediately upon approval, provided they do not affect database access. Apply verification appropriate to the change. A visual label does not exempt a combined database-access change. If classification is uncertain, use the overnight window; do not broaden an approval.

## C4. Qualification and safe execution
Automatic scheduling does not waive qualification, backup and recovery readiness, exact source identity, production-access checks or a safe match-runner state. Apply Amendment 1.2B and the applicable engine-release controls. If any prerequisite fails, defer implementation, preserve the safe committed state and report the blocker and any changes made. Do not silently deploy later or substitute an unqualified repair. Preserve pinned match conditions and accepted sporting records.

## C5. Existing calendar maintenance
The first-of-month 00:00-03:00 Eastern lifecycle reservation under Amendment 1.2A remains in force. A deployment assigned to that interval must coordinate with the 01:00 population checkpoint and must not run concurrently with conflicting lifecycle work. The daily 01:00 adoption start does not itself create a new nightly match blackout, alter fixture schedules or authorize a runner shutdown.

## C6. Scope of approval and implementation record
Approval to investigate, develop or qualify a change is not approval for production adoption. Once production implementation is approved, this timing policy applies without a second timing approval. Record the change classification, approval date, scheduled adoption time, actual outcome and any deferral. Existing authorization for Phase 6C at 01:00 Eastern on 10 December 2026 is retained.
