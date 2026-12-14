ALTER TABLE feed_sources ADD COLUMN sync_mode TEXT NOT NULL DEFAULT 'pins';
ALTER TABLE feed_sources ADD COLUMN catalog_config_json TEXT;
