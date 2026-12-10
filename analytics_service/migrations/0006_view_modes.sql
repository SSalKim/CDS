-- View mode (기본/모델비교/종합분석/예측경향) and the category chosen on screen. See VIEW_MODE_SCHEMA in src/data.js.
-- The Worker also applies this on first use.
ALTER TABLE events ADD COLUMN view_mode TEXT;
ALTER TABLE events ADD COLUMN screen_category TEXT;
ALTER TABLE series_daily ADD COLUMN screen_category TEXT;
DROP TRIGGER IF EXISTS events_rollup;
CREATE TRIGGER events_rollup AFTER INSERT ON events BEGIN
  INSERT INTO series_daily (day,visitor_key,session_key,series_key,outcome,view_context,device_class,menu,region,model_id,
    model_label,product_id,product_label,run_utc,detail_token,detail_label,events,load_sum,load_count,first_seen,last_seen,
    last_event_id,last_received_at,last_connection,screen_category)
  VALUES (strftime('%Y-%m-%d',NEW.occurred_at/1000,'unixepoch','+9 hours'),NEW.visitor_key,
    NEW.session_key,NEW.series_key,NEW.outcome,COALESCE(NEW.view_mode,NEW.view_context),NEW.device_class,NEW.menu,NEW.region,
    NEW.model_id,NEW.model_label,NEW.product_id,NEW.product_label,NEW.run_utc,NEW.detail_token,NEW.detail_label,1,
    COALESCE(NEW.load_ms,0),NEW.load_ms IS NOT NULL,NEW.occurred_at,NEW.occurred_at,NEW.event_id,NEW.received_at,
    NEW.connection_ciphertext,NEW.screen_category)
  ON CONFLICT(day,visitor_key,session_key,series_key,outcome,view_context,device_class) DO UPDATE SET events=events+1,load_sum=load_sum+excluded.load_sum,
    load_count=load_count+excluded.load_count,model_label=max(model_label,excluded.model_label),
    product_label=max(product_label,excluded.product_label),
    detail_label=CASE WHEN detail_label IS NULL OR excluded.detail_label>detail_label THEN excluded.detail_label ELSE detail_label END,
    screen_category=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.screen_category ELSE screen_category END,
    first_seen=min(first_seen,excluded.first_seen),last_seen=max(last_seen,excluded.last_seen),
    last_event_id=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_event_id ELSE last_event_id END,
    last_received_at=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_received_at ELSE last_received_at END,
    last_connection=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_connection ELSE last_connection END;
END;
