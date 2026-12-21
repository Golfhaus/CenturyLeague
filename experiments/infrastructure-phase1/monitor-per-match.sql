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
)
SELECT * FROM accepted ORDER BY accepted_at,fixture_id;
