# Regular-season scheduled fixture scope

The scheduled runner only needs the claimed fixture and its direct replacement children
for its readiness, duplicate-proposal recovery, supersession and acceptance paths.
Previously its lease-fenced competition read sent every fixture and pinned input;
each scheduled detail request also projected availability for every fixture.

The migration preserves the full authoritative category journal, journal hash validation,
revision checks, fixture identity and all eligibility/discipline and acceptance logic.
Only the existing regular-season lease wrapper returns the smaller fixture list.
The manual Registry and legacy runner retain the existing full competition read.
The helper is SECURITY INVOKER, private, and service-role only. The existing lease,
actor, kickoff, phase and conditional-series checks are unchanged.

Qualification: the isolated regular-runner tests compare the scoped read with the
unmodified canonical read filtered to the leased fixture and check full journal
equality, scope fencing, replacement child inclusion, permissions, rollback,
lost proposal/acceptance acknowledgements and normal acceptance.

Rollback: scripts/rollback/regular-v2-fixture-scope.sql restores the original lease
wrapper before removing the helper. No sporting evidence or jobs are modified by
either migration or rollback. A retained proposal must only be recovered through
the normal retry RPC and scheduled acceptance, not resimulated or manually inserted.
The read still verifies the full journal; a separately qualified checkpoint design
would be needed to eliminate history replay itself.
