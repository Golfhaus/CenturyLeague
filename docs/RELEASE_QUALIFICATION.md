# Century release qualification

Adopted December 31, 2026. Use **Century release qualification** in GitHub Actions for Match Engine releases and changes to data, access control, scheduling or the services connecting the engines. Existing appearance-only checks still apply to isolated Registry presentation changes.

## Decision rule

Require one successful run of **both environments on the same reviewed revision**. Record the commit, run URL, candidate identity, relevant source comparisons, database versions, failures, fixes and remaining live checks. A failed, cancelled, missing or stale job leaves qualification open. Review a changed source or migration before updating its expected fingerprint. Run the affected release through both environments again after a change.

1. **Native PostgreSQL** runs the existing league lifecycle and a separate candidate rehearsal on clean databases. Rehearse the actual registration order, rollback with records present, conflicting and duplicate requests, lost replies, scheduled execution and result acceptance. Preserve fixture identity and previous outcomes. Test the supported fallback explicitly.
2. **Local Supabase** runs the service stack on a fresh runner. Verify function definitions, ownership, effective permissions, role inheritance and row security. Inject a failure, reverse the successful install and reinstall. Test real local authentication, REST, Edge requests and browser sign-in for different roles. Check prohibited operations as well as permitted ones.

The jobs use standard GitHub-hosted Linux runners, loopback services, synthetic league records, read-only repository permissions and temporary test keys. No linked Supabase project, hosted branch, repository secrets, production exports or paid runner is needed. Keep fixture data and diagnostics suitable for public logs. Shut down the local stack after each run.

## Running the checks

Push an isolated `qualification/**` branch or use [Run workflow](https://github.com/Golfhaus/CenturyLeague/actions/workflows/qualification.yml) on the revision under review. Relevant pull requests also run automatically. Review all job conclusions and the actual test output. Keep ordinary CI, source locks, replay audits and release-specific studies in place.

For the next candidate, prepare its reviewed baseline, source manifest, reversible migration if applicable, isolated services and targeted assertions. Point the workflow at that candidate and retain the control. A green run of an older package proves only the older behavior. The release owner checks this standard before recommending adoption. GitHub branch protection is separate.

## What the January RC2 rehearsal covers

The [RC2 package](../qualification/rc2) holds test-only SQL and source overlays outside the deployed service and migration paths. The control keeps the existing lifecycle. The candidate uses a synthetic predecessor, a controlled clock, a development checkpoint, eight simulated daily movement receipts, generated registration data and a temporary approval valid only for a random test plan. Weather and the external compute transport are replaced by controlled inputs and in-process execution. No live scheduler runs.

Competition creation chooses the source once, after roster registration. Two PostgreSQL sessions must contend for the same competition. A late approval must leave an existing fallback season on v2.0. Check every scheduled fixture, the conditional slot, the accepted result and the recorded proposal digest. Validate that rollback refuses to rewrite a bound competition. Earlier independent sporting and hosted compute studies remain separate evidence.

The repository migration history predates some separately applied maintenance. Reviewed fixtures recreate the relevant movement eligibility checks, scope of a scheduled read and the projection update. Compare these with the live source using read-only inspections. The two services have different official and rehearsal modules. Preserve those differences when preparing the runtime trees.

## Production decision

Successful tests qualify a candidate for review. They grant no deployment or adoption authority. Verify the target source and permissions again, current recovery evidence, queue and release state, approval, and a permitted maintenance window. Keep private roster projections and post-registration confirmation outside public Actions.

For January, keep v2.0 as the saved default. Any approved RC2 selection must occur at competition registration and match the authorized evidence. Confirm the selected source across all fixtures and run the separate paired study with registered rosters afterwards. Escalate discrepancies before kickoff. Never change a bound season silently.
