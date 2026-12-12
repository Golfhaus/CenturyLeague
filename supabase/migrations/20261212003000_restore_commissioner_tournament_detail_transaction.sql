-- December 7 replaced this RPC and accidentally restored STABLE, undoing
-- 20261103131011_allow_tournament_detail_authorization_lock.sql. PostgREST
-- must allow the existing SELECT FOR SHARE commissioner authorization lock.
-- Preserve the function body, SECURITY INVOKER, search_path and grants.
alter function public.read_official_tournament_v1(uuid,uuid) volatile;
notify pgrst, 'reload schema';
