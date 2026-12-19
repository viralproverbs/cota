-- Sanity checks after seeding: each select must return one row with ok = true.
\set ON_ERROR_STOP on
select 'gauges on map' as check, count(*) = 11 as ok from gauges where on_map;
select 'asuncion datum' as check, zero_m = 54.04 as ok from gauges where id = 'asuncion';
select 'readings loaded' as check, count(*) > 15000 as ok from readings;
select 'asuncion 18 dec 2026 = 7.70' as check, level_m = 7.70 as ok from readings_best where gauge_id = 'asuncion' and date = '2026-12-18';
select 'asuncion 1983 record in hist' as check, max(level_m) = 9.01 as ok from readings where gauge_id = 'asuncion' and source = 'hist' and date between '1983-05-01' and '1983-06-30';
select '13 events' as check, count(*) = 13 as ok from events;
select '8 official forecasts' as check, count(*) = 8 as ok from official_forecasts;
select '11 validation rows' as check, count(*) = 11 as ok from validation;
select 'one run' as check, count(*) = 1 as ok from runs;
select 'forecast rows 12 gauges x 5 x 257' as check, count(*) = 12 * 5 * 257 as ok from forecasts;
select 'asuncion median crest 9.14' as check, peak_p50 = 9.14 as ok from forecast_summaries s join latest_run r on r.id = s.run_id where gauge_id = 'asuncion' and scenario = 'ALL';
select 'readings_6m has 11 mapped gauges' as check, count(distinct gauge_id) >= 11 as ok from readings_6m where gauge_id in (select id from gauges where on_map);
