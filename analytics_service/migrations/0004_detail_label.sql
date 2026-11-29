-- Human-readable aux-panel selection (e.g. '지점 108 서울'). The Worker also adds it on first use.
ALTER TABLE events ADD COLUMN detail_label TEXT;
