-- Read-only, trusted administrator. Do not expose payloads or ratings.
-- Use the journal for full evidence. Keep the registered public representation separate.
WITH pairs AS (
 SELECT d.fixture_id,a.accepted_at, p.id AS proposal_id, p.result_sha256,
        pg_column_size(p.result) AS public_stored_bytes,
        pg_column_size(j.result) AS journal_stored_bytes,
        j.result AS ledger,i.match_input AS pin,
        CASE
          WHEN a.fixture_id IS NULL OR p.id IS NULL THEN 'missing_registration'
          WHEN m.fixture_id IS NULL OR s.id IS NULL OR b.competition_id IS NULL THEN 'invalid_scope'
          WHEN j.id IS NULL THEN 'missing_journal'
          WHEN e.id IS NULL OR e.actor_id IS DISTINCT FROM a.accepted_by
            OR e.payload#>>'{accepted,proposalId}' IS DISTINCT FROM p.id::text
            OR e.payload#>>'{accepted,fixtureId}' IS DISTINCT FROM d.fixture_id::text
            OR e.payload#>>'{accepted,competitionId}' IS DISTINCT FROM m.competition_id::text
            OR e.payload#>>'{accepted,resultSHA256}' IS DISTINCT FROM p.result_sha256 THEN 'invalid_acceptance'
          WHEN j.generated_by IS DISTINCT FROM p.generated_by
            OR j.fixture_id IS DISTINCT FROM d.fixture_id::text
            OR j.result_sha256 IS DISTINCT FROM p.result_sha256
            OR j.result_sha256 IS DISTINCT FROM encode(sha256(convert_to(j.result::text,'UTF8')),'hex')
            OR j.result->>'id' IS DISTINCT FROM j.fixture_id OR j.result->>'status' IS DISTINCT FROM 'complete'
            OR nullif(j.result->>'engineVersion','') IS NULL OR jsonb_typeof(j.result->'events') IS DISTINCT FROM 'array'
            THEN 'invalid_ledger'
          WHEN i.fixture_id IS NULL OR i.match_input IS DISTINCT FROM j.result->'input'
            OR i.input_sha256 IS DISTINCT FROM encode(sha256(convert_to(i.match_input::text,'UTF8')),'hex') THEN 'invalid_input'
          WHEN p.result=jsonb_build_object('storage','official-reference-v1',
             'scores',j.result->'scores','winner',j.result->'winner',
             'input',jsonb_build_object('teams',jsonb_build_array(
               jsonb_build_object('id',j.result#>'{input,teams,0,id}','name',j.result#>'{input,teams,0,name}'),
               jsonb_build_object('id',j.result#>'{input,teams,1,id}','name',j.result#>'{input,teams,1,name}')))) THEN 'reference'
          WHEN p.result::text=j.result::text THEN 'full_mirror'
          ELSE 'invalid_public'
        END AS evidence_state
 FROM public.official_result_dispositions d
 LEFT JOIN public.match_results a ON a.fixture_id=d.fixture_id
 LEFT JOIN public.match_proposals p ON p.id=a.proposal_id AND p.fixture_id=d.fixture_id
 LEFT JOIN private.official_fixture_metadata m ON m.fixture_id=d.fixture_id AND m.stream_id=d.stream_id
 LEFT JOIN private.official_competition_bindings b ON b.competition_id=m.competition_id AND b.stream_id=d.stream_id
 LEFT JOIN private.competition_operation_streams_candidate s ON s.id=d.stream_id AND s.purpose='official'
 LEFT JOIN private.competition_operation_proposals_candidate j ON j.id=p.id AND j.stream_id=d.stream_id
 LEFT JOIN private.competition_operation_events_candidate e ON e.stream_id=d.stream_id AND e.id=d.accepted_event_id AND e.source_proposal_id=p.id
 LEFT JOIN private.official_fixture_inputs i ON i.fixture_id=d.fixture_id
 WHERE d.voided_by IS NULL
), classified AS MATERIALIZED (
 SELECT fixture_id,accepted_at,evidence_state,public_stored_bytes,journal_stored_bytes,
        CASE WHEN evidence_state IN ('reference','full_mirror') THEN ledger END AS result,
        octet_length(pin::text) AS pinned_input_bytes
 FROM pairs
), accepted AS (
 SELECT fixture_id,accepted_at,evidence_state,public_stored_bytes,journal_stored_bytes,
        result->>'engineVersion' AS engine,
        CASE WHEN result IS NOT NULL THEN journal_stored_bytes END AS stored_bytes,
        octet_length(result::text) AS logical_bytes,
        CASE WHEN evidence_state='full_mirror' THEN public_stored_bytes WHEN evidence_state='reference' THEN 0 END AS duplicate_stored_bytes,
        CASE WHEN evidence_state='full_mirror' THEN true END AS duplicate_exact,
        octet_length((result->'events')::text) AS event_bytes,
        jsonb_array_length(result->'events') AS event_count,
        octet_length((result->'input')::text) AS input_bytes,
        CASE WHEN result IS NOT NULL THEN coalesce(octet_length((result->'input'->'weather')::text),0) END AS weather_input_bytes,
        CASE WHEN result IS NOT NULL THEN coalesce(octet_length((result->'weatherTelemetry')::text),0) END AS weather_telemetry_bytes,
        CASE WHEN result IS NOT NULL THEN coalesce(octet_length((result->'labTelemetry')::text),0) END AS psychology_bytes,
        CASE WHEN result IS NOT NULL THEN coalesce(octet_length((result->'halftimeTelemetry')::text),0) END AS halftime_bytes,
        CASE WHEN result IS NOT NULL THEN coalesce((SELECT sum(octet_length(e::text)) FROM jsonb_array_elements(result->'events') e WHERE e->>'type'='halftime_decision'),0) END AS halftime_event_bytes,
        pinned_input_bytes
 FROM classified
), measurements AS (
 SELECT engine, count(*) AS matches,
 round(avg(logical_bytes)) AS mean_logical_bytes,
 round(avg(stored_bytes)) AS mean_stored_bytes,
 percentile_disc(.5) WITHIN GROUP(ORDER BY logical_bytes) AS p50_logical_bytes,
 percentile_disc(.95) WITHIN GROUP(ORDER BY logical_bytes) AS p95_logical_bytes,
 percentile_disc(.5) WITHIN GROUP(ORDER BY stored_bytes) AS p50_stored_bytes,
 percentile_disc(.95) WITHIN GROUP(ORDER BY stored_bytes) AS p95_stored_bytes,
 count(*) FILTER(WHERE duplicate_exact IS TRUE) AS exact_mirrors,
 count(*) FILTER(WHERE evidence_state='reference') AS verified_references,
 count(*) FILTER(WHERE evidence_state NOT IN ('reference','full_mirror')) AS integrity_errors,
 count(*) FILTER(WHERE evidence_state IN ('missing_journal','missing_registration')) AS missing_pairs,
 count(*) FILTER(WHERE evidence_state='invalid_public') AS mirror_mismatches,
 sum(public_stored_bytes) FILTER(WHERE evidence_state='reference') AS reference_bytes,
 sum(public_stored_bytes) AS public_payload_bytes, sum(journal_stored_bytes) AS journal_payload_bytes,
 sum(event_count) AS total_events, sum(event_bytes) AS total_event_bytes,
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
 to_regclass('private.v2_weather_hours_v1') IS NOT NULL AS weather_hours_present,
 pg_total_relation_size(to_regclass('private.v2_weather_weekly_profiles_v1')) AS weather_weekly_bytes,
 pg_total_relation_size(to_regclass('private.v2_weather_hours_v1')) AS weather_hours_bytes,
 pg_total_relation_size(to_regclass('private.v2_weather_sources_v1')) AS weather_sources_bytes,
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
