-- Current registration coverage. Inspect all counts; do not call exhibition or validation-only records missing mirrors.
-- Use monitor.sql alongside this query for full digest, acceptance, scope and projection validation.
SELECT
 (SELECT count(*) FROM public.match_proposals) AS public_proposals,
 (SELECT count(*) FROM private.competition_operation_proposals_candidate) AS private_proposals,
 (SELECT count(*) FROM public.match_proposals p JOIN public.competition_fixtures f ON f.id=p.fixture_id JOIN public.competitions c ON c.id=f.competition_id WHERE c.classification='exhibition') AS exhibitions,
 (SELECT count(*) FROM private.competition_operation_proposals_candidate j JOIN private.competition_operation_streams_candidate s ON s.id=j.stream_id WHERE s.purpose='validation') AS validation_proposals,
 (SELECT count(*) FROM public.official_result_dispositions WHERE voided_by IS NOT NULL) AS voided,
 (SELECT count(*) FROM public.match_proposals p JOIN public.competition_fixtures f ON f.id=p.fixture_id JOIN public.competitions c ON c.id=f.competition_id
    LEFT JOIN public.match_results a ON a.fixture_id=p.fixture_id AND a.proposal_id=p.id
    LEFT JOIN public.official_result_dispositions d ON d.fixture_id=a.fixture_id
    WHERE c.classification='competitive' AND d.fixture_id IS NULL) AS unregistered_or_staged,
 (SELECT count(*) FROM private.competition_operation_proposals_candidate j JOIN private.competition_operation_streams_candidate s ON s.id=j.stream_id
    WHERE s.purpose='official' AND NOT EXISTS (SELECT 1 FROM public.match_proposals p JOIN private.official_fixture_metadata m ON p.fixture_id=m.fixture_id
      WHERE p.id=j.id AND p.fixture_id::text=j.fixture_id AND m.stream_id=j.stream_id)) AS unpaired_official_journals,
 (SELECT count(*) FROM private.v2_weather_weekly_profiles_v1) AS weekly_profiles,
 (SELECT sum(sample_hours) FROM private.v2_weather_weekly_profiles_v1) AS profile_hours,
 (SELECT bool_and(enabled) FROM private.v2_weather_weekly_release_v1) AS weekly_enabled,
 to_regclass('private.v2_weather_hours_v1') IS NOT NULL AS hours_present,
 to_regclass('private.v2_weather_sources_v1') IS NOT NULL AS sources_present;

SELECT schemaname,relname,n_live_tup AS estimated_rows,pg_total_relation_size(relid) AS total_bytes,
 pg_table_size(relid) AS table_bytes,pg_indexes_size(relid) AS index_bytes
FROM pg_stat_user_tables WHERE schemaname IN ('public','private') ORDER BY total_bytes DESC;
