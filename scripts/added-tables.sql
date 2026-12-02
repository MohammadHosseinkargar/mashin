  -- جداولی که بعداً به پروژه اضافه شدند
  -- اجرا: psql "postgresql://USER:PASSWORD@HOST:PORT/DBNAME" -f scripts/added-tables.sql

  CREATE TABLE IF NOT EXISTS tracked_vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    row_number INTEGER NOT NULL,
    car_name VARCHAR(200) NOT NULL,
    chassis_suffix VARCHAR(16) NOT NULL,
    owner_name VARCHAR(200) NOT NULL,
    owner_phone VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'in_transit',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tracked_chassis ON tracked_vehicles(chassis_suffix);
  CREATE INDEX IF NOT EXISTS idx_tracked_row ON tracked_vehicles(row_number);

  CREATE TABLE IF NOT EXISTS analytics_events (
    id UUID PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    day DATE NOT NULL,
    path TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    source VARCHAR(20) NOT NULL DEFAULT 'direct',
    referrer_host VARCHAR(255) NOT NULL DEFAULT '',
    device VARCHAR(20) NOT NULL DEFAULT 'desktop',
    os VARCHAR(60) NOT NULL DEFAULT '',
    browser VARCHAR(60) NOT NULL DEFAULT '',
    session_id TEXT NOT NULL,
    visitor_id TEXT NOT NULL,
    is_new_visitor BOOLEAN NOT NULL DEFAULT false,
    is_bot BOOLEAN NOT NULL DEFAULT false,
    is_admin BOOLEAN NOT NULL DEFAULT false
  );
  CREATE INDEX IF NOT EXISTS idx_analytics_day ON analytics_events(day);
  CREATE INDEX IF NOT EXISTS idx_analytics_visitor ON analytics_events(visitor_id);
  CREATE INDEX IF NOT EXISTS idx_analytics_occurred ON analytics_events(occurred_at DESC);

  CREATE TABLE IF NOT EXISTS seo_pages (
    path TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    keywords TEXT NOT NULL DEFAULT '',
    og_image TEXT NOT NULL DEFAULT '',
    canonical TEXT NOT NULL DEFAULT '',
    noindex BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  `