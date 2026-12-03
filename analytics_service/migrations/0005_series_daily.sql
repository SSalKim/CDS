-- Dashboard rollup (see ROLLUP_SCHEMA in src/data.js). The Worker also creates it on first use.
CREATE TABLE IF NOT EXISTS series_daily (
  day TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  session_key TEXT NOT NULL,
  series_key TEXT NOT NULL,
  outcome TEXT NOT NULL,
  view_context TEXT NOT NULL,
  device_class TEXT NOT NULL,
  menu TEXT NOT NULL,
  region TEXT NOT NULL,
  model_id TEXT NOT NULL,
  model_label TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_label TEXT NOT NULL,
  run_utc TEXT NOT NULL,
  detail_token TEXT NOT NULL,
  detail_label TEXT,
  events INTEGER NOT NULL,
  load_sum INTEGER NOT NULL,
  load_count INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  last_event_id TEXT NOT NULL,
  last_received_at INTEGER NOT NULL,
  last_connection TEXT,
  PRIMARY KEY (day,visitor_key,session_key,series_key,outcome,view_context,device_class)
) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS events_rollup AFTER INSERT ON events BEGIN
  INSERT INTO series_daily VALUES (strftime('%Y-%m-%d',NEW.occurred_at/1000,'unixepoch','+9 hours'),NEW.visitor_key,
    NEW.session_key,NEW.series_key,NEW.outcome,NEW.view_context,NEW.device_class,NEW.menu,NEW.region,NEW.model_id,
    NEW.model_label,NEW.product_id,NEW.product_label,NEW.run_utc,NEW.detail_token,NEW.detail_label,1,
    COALESCE(NEW.load_ms,0),NEW.load_ms IS NOT NULL,NEW.occurred_at,NEW.occurred_at,NEW.event_id,NEW.received_at,
    NEW.connection_ciphertext)
  ON CONFLICT(day,visitor_key,session_key,series_key,outcome,view_context,device_class) DO UPDATE SET events=events+1,load_sum=load_sum+excluded.load_sum,
    load_count=load_count+excluded.load_count,model_label=max(model_label,excluded.model_label),
    product_label=max(product_label,excluded.product_label),
    detail_label=CASE WHEN detail_label IS NULL OR excluded.detail_label>detail_label THEN excluded.detail_label ELSE detail_label END,
    first_seen=min(first_seen,excluded.first_seen),last_seen=max(last_seen,excluded.last_seen),
    last_event_id=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_event_id ELSE last_event_id END,
    last_received_at=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_received_at ELSE last_received_at END,
    last_connection=CASE WHEN (excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id) THEN excluded.last_connection ELSE last_connection END;
END;
INSERT INTO series_daily SELECT day,visitor_key,session_key,series_key,outcome,view_context,device_class,menu,region,model_id,
  MAX(model_label),product_id,MAX(product_label),run_utc,detail_token,MAX(detail_label),COUNT(*),COALESCE(SUM(load_ms),0),
  COUNT(load_ms),MIN(occurred_at),MAX(occurred_at),MAX(CASE WHEN rn=1 THEN event_id END),
  MAX(CASE WHEN rn=1 THEN received_at END),MAX(CASE WHEN rn=1 THEN connection_ciphertext END)
  FROM (SELECT *,strftime('%Y-%m-%d',occurred_at/1000,'unixepoch','+9 hours') AS day,ROW_NUMBER() OVER (PARTITION BY strftime('%Y-%m-%d',occurred_at/1000,'unixepoch','+9 hours'),visitor_key,session_key,series_key,outcome,
    view_context,device_class ORDER BY occurred_at DESC,event_id DESC) AS rn FROM events)
  WHERE true GROUP BY day,visitor_key,session_key,series_key,outcome,view_context,device_class ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS events_series ON events(visitor_key,series_key,occurred_at);
DROP INDEX IF EXISTS events_scope;
