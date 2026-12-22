-- Farthest lead time seen per rollup row, and the "my browser" mark on aliases. See LEAD_SCHEMA in src/data.js.
-- The Worker also applies this on first use.
ALTER TABLE series_daily ADD COLUMN max_lead REAL;
ALTER TABLE visitor_aliases ADD COLUMN mine INTEGER NOT NULL DEFAULT 0;
DROP TRIGGER IF EXISTS events_rollup;
CREATE TRIGGER events_rollup AFTER INSERT ON events BEGIN
  INSERT INTO series_daily (day,visitor_key,session_key,series_key,outcome,view_context,device_class,menu,region,model_id,
    model_label,product_id,product_label,run_utc,detail_token,detail_label,events,load_sum,load_count,first_seen,last_seen,
    last_event_id,last_received_at,last_connection,screen_category,max_lead)
  VALUES (strftime('%Y-%m-%d',NEW.occurred_at/1000,'unixepoch','+9 hours'),NEW.visitor_key,
    NEW.session_key,NEW.series_key,NEW.outcome,COALESCE(NEW.view_mode,NEW.view_context),NEW.device_class,NEW.menu,NEW.region,
    NEW.model_id,NEW.model_label,NEW.product_id,NEW.product_label,NEW.run_utc,NEW.detail_token,NEW.detail_label,1,
    COALESCE(NEW.load_ms,0),NEW.load_ms IS NOT NULL,NEW.occurred_at,NEW.occurred_at,NEW.event_id,NEW.received_at,
    NEW.connection_ciphertext,NEW.screen_category,NEW.forecast_hour)
  ON CONFLICT(day,visitor_key,session_key,series_key,outcome,view_context,device_class) DO UPDATE SET events=events+1,load_sum=load_sum+excluded.load_sum,
    load_count=load_count+excluded.load_count,model_label=max(model_label,excluded.model_label),
    product_label=max(product_label,excluded.product_label),
    detail_label=CASE WHEN detail_label IS NULL OR excluded.detail_label>detail_label THEN excluded.detail_label ELSE detail_label END,
    screen_category=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.screen_category ELSE screen_category END,
    max_lead=CASE WHEN max_lead IS NULL OR excluded.max_lead>max_lead THEN excluded.max_lead ELSE max_lead END,
    first_seen=min(first_seen,excluded.first_seen),last_seen=max(last_seen,excluded.last_seen),
    last_event_id=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_event_id ELSE last_event_id END,
    last_received_at=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_received_at ELSE last_received_at END,
    last_connection=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_connection ELSE last_connection END;
END;
UPDATE series_daily SET max_lead=(SELECT MAX(forecast_hour) FROM events WHERE events.visitor_key=series_daily.visitor_key
  AND events.series_key=series_daily.series_key AND events.session_key=series_daily.session_key AND events.outcome=series_daily.outcome
  AND events.occurred_at BETWEEN series_daily.first_seen AND series_daily.last_seen
  AND COALESCE(events.view_mode,events.view_context)=series_daily.view_context) WHERE max_lead IS NULL;
