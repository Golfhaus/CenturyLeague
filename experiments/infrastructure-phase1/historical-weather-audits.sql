-- Optional historical audits only. Execute individually only when both hourly relations exist,
-- data is still retained and a full archive scan is authorized and necessary.
SELECT count(*) AS hours,
 max(scale(temperature)) AS temperature_scale,max(scale(humidity)) AS humidity_scale,max(scale(rain)) AS rain_scale,
 max(scale(wind)) AS wind_scale,max(scale(gust)) AS gust_scale,max(scale(direction)) AS direction_scale,
 count(*) FILTER(WHERE record_id<>sha256(convert_to(format('["century-era5-hourly-v1","%s",%s,"%s","%s"]',venue_id,venue_version,to_char(valid_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),response_sha256),'UTF8'))) AS invalid_ids,
 count(*) FILTER(WHERE temperature*10 NOT BETWEEN -32768 AND 32767 OR humidity NOT BETWEEN -32768 AND 32767 OR rain*10 NOT BETWEEN -32768 AND 32767 OR wind*10 NOT BETWEEN -32768 AND 32767 OR gust*10 NOT BETWEEN -32768 AND 32767 OR direction NOT BETWEEN -32768 AND 32767) AS out_of_range
FROM private.v2_weather_hours_v1 JOIN private.v2_weather_sources_v1 USING(source_id);

WITH blocks AS (
 SELECT venue_id,venue_version,source_id,count(*) n,min(valid_at) starts_at,max(valid_at) ends_at,count(DISTINCT valid_at) unique_hours,
 count(*) FILTER(WHERE date_trunc('hour',valid_at)<>valid_at) non_hour_rows FROM private.v2_weather_hours_v1 GROUP BY 1,2,3
)
SELECT count(*) AS groups,sum(n) AS total_hours,min(n) AS min_hours,max(n) AS max_hours,
 count(*) FILTER(WHERE n<>unique_hours OR n<>(extract(epoch FROM (ends_at-starts_at))/3600+1)::bigint OR n>8784 OR non_hour_rows<>0) AS block_failures
FROM blocks;

