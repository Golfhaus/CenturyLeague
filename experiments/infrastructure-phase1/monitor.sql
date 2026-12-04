-- Aggregate-only, read-only query for manual December observations. No match IDs,
-- player ratings, payload contents, tokens, or production schema changes.
-- Run from a trusted administrative connection. PostgreSQL 17; no extensions required.
WITH accepted AS (
 SELECT p.result, p.result_sha256,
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
), measurements AS (
 SELECT result->>'engineVersion' AS engine, count(*) AS matches,
 round(avg(logical_bytes)) AS mean_logical_bytes,
 round(avg(stored_bytes)) AS mean_stored_bytes,
 percentile_disc(.5) WITHIN GROUP(ORDER BY logical_bytes) AS p50_logical_bytes,
 percentile_disc(.95) WITHIN GROUP(ORDER BY logical_bytes) AS p95_logical_bytes,
 percentile_disc(.5) WITHIN GROUP(ORDER BY stored_bytes) AS p50_stored_bytes,
 percentile_disc(.95) WITHIN GROUP(ORDER BY stored_bytes) AS p95_stored_bytes,
 count(*) FILTER(WHERE duplicate_exact IS TRUE) AS exact_mirrors,
 count(*) FILTER(WHERE duplicate_exact IS FALSE) AS mirror_mismatches,
 sum(duplicate_stored_bytes) AS duplicate_stored_bytes,
 round(avg(event_count)) AS mean_event_count,round(avg(event_bytes)) AS mean_event_bytes,
 round(avg(input_bytes)) AS mean_input_bytes,round(avg(pinned_input_bytes)) AS mean_pinned_input_bytes,
 round(avg(weather_input_bytes)) AS mean_weather_input_bytes,
 round(avg(weather_telemetry_bytes)) AS mean_weather_telemetry_bytes,
 round(avg(psychology_bytes)) AS mean_psychology_bytes,
 round(avg(halftime_bytes)) AS mean_halftime_bytes,
 round(avg(halftime_event_bytes)) AS mean_halftime_event_bytes
 FROM accepted GROUP BY 1
)
SELECT now() AS measured_at,
 pg_database_size(current_database()) AS database_bytes,
 pg_total_relation_size('private.v2_weather_hours_v1') AS weather_hours_bytes,
 pg_total_relation_size('private.v2_weather_sources_v1') AS weather_sources_bytes,
 pg_total_relation_size('public.match_proposals') AS public_proposal_relation_bytes,
 pg_total_relation_size('private.competition_operation_proposals_candidate') AS private_proposal_relation_bytes,
 pg_total_relation_size('private.competition_operation_events_candidate') AS journal_relation_bytes,
 (SELECT count(*) FROM private.competition_operation_events_candidate) AS journal_events,
 (SELECT coalesce(sum(octet_length(payload::text)),0) FROM private.competition_operation_events_candidate) AS journal_logical_bytes,
 (SELECT count(*) FROM private.official_v2_condition_pins) AS condition_pins,
 (SELECT coalesce(sum(octet_length(payload)),0) FROM private.official_v2_condition_pins) AS condition_pin_logical_bytes,
 (SELECT count(*) FROM private.official_v2_weather_pins) AS weather_pins,
 (SELECT coalesce(sum(octet_length(payload)),0) FROM private.official_v2_weather_pins) AS weather_pin_logical_bytes,
 (SELECT count(*) FROM private.v2_discipline_tariff_receipts) AS tariff_receipts,
 (SELECT coalesce(sum(octet_length(decision::text)),0) FROM private.v2_discipline_tariff_receipts) AS tariff_logical_bytes,
 (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY engine),'[]') FROM measurements m) AS engines;
