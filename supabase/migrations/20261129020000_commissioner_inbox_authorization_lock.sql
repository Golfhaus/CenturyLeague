-- The service-role inbox uses the same commissioner authorization row lock as
-- other official reads. PostgREST must not invoke it in a read-only transaction.
-- This changes transaction classification only; the inbox remains a read query.
alter function public.commissioner_inbox_v1(uuid) volatile;
