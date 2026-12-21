-- Cheap inventory for the daily check. No full payload comparisons or weather scans.
-- Map immutable pinned source hashes verified against every accepted journal ledger on Dec 21.
-- Read the scoped journal directly for unknown engines. A missing link invalidates coverage.
WITH inventory AS (
 SELECT d.fixture_id,a.accepted_at,d.voided_by IS NOT NULL AS voided,
        CASE i.match_input#>>'{provenance,engineSourceSHA256}'
          WHEN '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7' THEN '2.0.0-lab'
          WHEN 'c221b03cd89fb52ea13294a6686e47f9ded99a08f77b0c520fe5498657f58bc5' THEN '0.2.0-availability-candidate'
          ELSE j.result->>'engineVersion' END AS engine,
        p.result->>'storage' AS storage,
        p.result_sha256 AS digest,
        (m.fixture_id IS NOT NULL AND s.id IS NOT NULL AND j.id IS NOT NULL
         AND j.fixture_id=d.fixture_id::text AND j.result_sha256=p.result_sha256
         AND j.generated_by=p.generated_by AND e.id IS NOT NULL AND e.actor_id=a.accepted_by
         AND e.payload#>>'{accepted,resultSHA256}'=p.result_sha256
         AND i.fixture_id IS NOT NULL) IS TRUE AS linked
 FROM public.official_result_dispositions d
 LEFT JOIN public.match_results a ON a.fixture_id=d.fixture_id
 LEFT JOIN public.match_proposals p ON p.id=a.proposal_id AND p.fixture_id=d.fixture_id
 LEFT JOIN private.official_fixture_metadata m ON m.fixture_id=d.fixture_id AND m.stream_id=d.stream_id
 LEFT JOIN private.competition_operation_streams_candidate s ON s.id=d.stream_id AND s.purpose='official'
 LEFT JOIN private.competition_operation_proposals_candidate j ON j.id=p.id AND j.stream_id=d.stream_id
 LEFT JOIN private.competition_operation_events_candidate e ON e.stream_id=d.stream_id AND e.id=d.accepted_event_id AND e.source_proposal_id=p.id
 LEFT JOIN private.official_fixture_inputs i ON i.fixture_id=d.fixture_id
)
SELECT pg_database_size(current_database()) AS database_bytes,
       to_regclass('private.v2_weather_hours_v1') IS NOT NULL AS hourly_relation_present,
       pg_total_relation_size(to_regclass('private.v2_weather_hours_v1')) AS hourly_relation_bytes,
       (SELECT count(*) FROM public.match_results a JOIN public.competition_fixtures f ON f.id=a.fixture_id
          JOIN public.competitions c ON c.id=f.competition_id AND c.classification='competitive'
          LEFT JOIN public.official_result_dispositions d USING(fixture_id) WHERE d.fixture_id IS NULL) AS missing_dispositions,
       fixture_id,accepted_at,voided,engine,storage,digest,linked
FROM inventory ORDER BY accepted_at,fixture_id;
