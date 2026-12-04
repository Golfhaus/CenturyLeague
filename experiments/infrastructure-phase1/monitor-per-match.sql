-- Per-match administrative observations; returns fixture IDs and counts/sizes only.
-- No player ratings, result payloads, credentials or production changes.
-- Run only from a trusted administrative connection (PostgreSQL 17).
WITH accepted AS (
 SELECT d.fixture_id, a.accepted_at, p.result->>'engineVersion' AS engine,
        pg_column_size(p.result) AS stored_bytes,
        octet_length(p.result::text) AS logical_bytes,
        pg_column_size(c.result) AS duplicate_stored_bytes,
        CASE WHEN c.id IS NOT NULL THEN p.result=c.result AND p.result_sha256=c.result_sha256 END AS duplicate_exact,
        octet_length((p.result->'events')::text) AS event_bytes,
        jsonb_array_length(p.result->'events') AS event_count,
        octet_length((p.result->'input')::text) AS input_bytes,
        coalesce(octet_length((p.result->'input'->'weather')::text),0) AS weather_input_bytes,
        coalesce(octet_length((p.result->'weatherTelemetry')::text),0) AS weather_telemetry_bytes,
        coalesce(octet_length((p.result->'labTelemetry')::text),0) AS psychology_bytes,
        coalesce(octet_length((p.result->'halftimeTelemetry')::text),0) AS halftime_bytes,
        coalesce((SELECT sum(octet_length(e::text)) FROM jsonb_array_elements(p.result->'events') e WHERE e->>'type'='halftime_decision'),0) AS halftime_event_bytes,
        coalesce(octet_length(i.match_input::text),0) AS pinned_input_bytes
 FROM public.official_result_dispositions d
 JOIN public.match_results a ON a.fixture_id=d.fixture_id
 JOIN public.match_proposals p ON p.id=a.proposal_id
 LEFT JOIN private.competition_operation_proposals_candidate c ON c.id=p.id
 LEFT JOIN private.official_fixture_inputs i ON i.fixture_id=d.fixture_id
 WHERE d.voided_by IS NULL
)
SELECT * FROM accepted ORDER BY accepted_at,fixture_id;
