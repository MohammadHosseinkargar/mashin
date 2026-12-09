import { Pool } from "pg";
import type {
  AnalyticsAggregate, AnalyticsBucket, AnalyticsCounts, AnalyticsEvent, AnalyticsRealtime,
  ConsultationInput, ConsultationRequest, ExchangeRate, ImportFee, ImportFeeInput, ImportSettings,
  RequestStatus, SeoIntegrations, SeoPageInput, SeoPageSetting, SiteSettings,
  TrackedVehicle, TrackedVehicleInput, TrackedVehicleQuery,
  TransportRequest, TransportRequestInput, Vehicle, VehicleInput, VehicleQuery,
} from "../types";
import { emptyAggregate, fillDaily } from "../analytics";
import { DEFAULT_IMPORT_SETTINGS, DEFAULT_SEO_INTEGRATIONS, DEFAULT_SETTINGS, hasBrokenPrice, vehicleTitle, type Store } from "./store";
import { SEED_FEES, SEED_VEHICLES } from "./seed";
import { cached, invalidate } from "../cache";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand VARCHAR(100) NOT NULL,
  model VARCHAR(200) NOT NULL,
  model_year INTEGER NOT NULL,
  aed_price NUMERIC(14,2) NOT NULL,
  images TEXT[] NOT NULL DEFAULT '{}',
  specifications JSONB NOT NULL DEFAULT '{}',
  mileage INTEGER NOT NULL DEFAULT 0,
  engine_capacity INTEGER NOT NULL DEFAULT 0,
  fuel_type VARCHAR(20) NOT NULL DEFAULT 'petrol',
  transmission VARCHAR(20) NOT NULL DEFAULT 'automatic',
  features TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'available',
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vehicles_brand ON vehicles(brand);
CREATE INDEX IF NOT EXISTS idx_vehicles_published ON vehicles(is_published);
CREATE INDEX IF NOT EXISTS idx_vehicles_created ON vehicles(created_at DESC);

CREATE TABLE IF NOT EXISTS exchange_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rate NUMERIC(14,2) NOT NULL,
  source VARCHAR(200) NOT NULL,
  is_manual BOOLEAN NOT NULL DEFAULT true,
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS import_fees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  type VARCHAR(20) NOT NULL,
  value NUMERIC(16,2) NOT NULL,
  currency VARCHAR(20) NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS consultation_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  phone VARCHAR(50) NOT NULL,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_title VARCHAR(400),
  message TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_requests_submitted ON consultation_requests(submitted_at DESC);

CREATE TABLE IF NOT EXISTS transport_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  car_model VARCHAR(200) NOT NULL,
  model_year INTEGER NOT NULL,
  condition VARCHAR(20) NOT NULL,
  city VARCHAR(40) NOT NULL,
  fee_aed NUMERIC(14,2) NOT NULL DEFAULT 0,
  owner_name VARCHAR(200) NOT NULL,
  owner_phone VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_transport_requests_submitted ON transport_requests(submitted_at DESC);

CREATE TABLE IF NOT EXISTS app_kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
`;

const g = globalThis as unknown as { __pgPool?: Pool; __pgReady?: Promise<void> };

/**
 * ایندکس‌های لازم برای کوئری‌های پرتکرار عمومی. جدا از SCHEMA اجرا می‌شوند تا
 * اگر ساخت ایندکس (مثلاً هنگام بالا آمدن هم‌زمان چند instance) خطا داد،
 * سرویس بالا بیاید و در بوت بعدی دوباره تلاش شود.
 */
const INDEXES = `
CREATE INDEX IF NOT EXISTS idx_vehicles_published_created ON vehicles(created_at DESC) WHERE is_published;
CREATE INDEX IF NOT EXISTS idx_vehicles_published_year_created ON vehicles(model_year, created_at DESC) WHERE is_published;
CREATE INDEX IF NOT EXISTS idx_vehicles_published_brand_created ON vehicles(brand, created_at DESC) WHERE is_published;
CREATE INDEX IF NOT EXISTS idx_vehicles_external_id ON vehicles ((specifications->>'externalId'));
CREATE INDEX IF NOT EXISTS idx_analytics_human_day ON analytics_events(day) WHERE NOT is_bot AND NOT is_admin;
CREATE INDEX IF NOT EXISTS idx_analytics_human_occurred ON analytics_events(occurred_at DESC) WHERE NOT is_bot AND NOT is_admin;
`;

/** حداکثر اتصال هر instance؛ با PG_POOL_MAX قابل تنظیم است (PgBouncer لازم نیست). */
const POOL_MAX = Number(process.env.PG_POOL_MAX) || 20;
/** یک کوئری کند نباید کل pool را برای همیشه قفل کند. */
const STATEMENT_TIMEOUT_MS = Number(process.env.PG_STATEMENT_TIMEOUT_MS) || 10_000;

function pool(): Pool {
  if (!g.__pgPool) {
    g.__pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: STATEMENT_TIMEOUT_MS,
      query_timeout: STATEMENT_TIMEOUT_MS + 5_000,
    });
    g.__pgPool.on("error", (e) => console.error("[pg] idle client error", e));
  }
  return g.__pgPool;
}

/**
 * ساخت schema و داده‌های اولیه. با چند instance که هم‌زمان بالا می‌آیند،
 * قفل مشورتی تراکنشی تضمین می‌کند فقط یکی این کار را انجام دهد؛ بقیه منتظر
 * می‌مانند و بعد از commitِ آن، مقدار `seeded` را می‌بینند (وگرنه نرخ/هزینه‌های
 * تکراری درج می‌شد).
 */
async function init(): Promise<void> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    // انتظار برای قفل ممکن است طول بکشد؛ statement_timeout معمول pool برای این یکی کافی نیست
    await client.query("SET LOCAL statement_timeout = '300s'");
    await client.query("SELECT pg_advisory_xact_lock($1)", [728_913_002]);
    await client.query(SCHEMA);
    // ایندکس‌ها در savepoint تا خطای احتمالی کل تراکنش را از بین نبرد
    await client.query("SAVEPOINT indexes");
    try {
      await client.query(INDEXES);
      await client.query("RELEASE SAVEPOINT indexes");
    } catch (err) {
      await client.query("ROLLBACK TO SAVEPOINT indexes");
      console.warn("[pg] index setup skipped:", err instanceof Error ? err.message : err);
    }
    const seeded = await client.query("SELECT 1 FROM app_kv WHERE key = 'seeded'");
    if (seeded.rowCount === 0) {
      await client.query("INSERT INTO exchange_rates (rate, source, is_manual) VALUES (17000, 'مقدار نمونه (دستی)', true)");
      for (const f of SEED_FEES) {
        await client.query("INSERT INTO import_fees (name,type,value,currency,is_enabled,description) VALUES ($1,$2,$3,$4,$5,$6)", [f.name, f.type, f.value, f.currency, f.isEnabled, f.description]);
      }
      if (process.env.SEED_DEMO === "true") {
        for (const v of SEED_VEHICLES) await insertVehicle(v);
      }
      await client.query("INSERT INTO app_kv (key, value) VALUES ('seeded', 'true') ON CONFLICT (key) DO NOTHING");
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function ready(): Promise<void> {
  if (!g.__pgReady) {
    g.__pgReady = init().catch((e) => {
      g.__pgReady = undefined; // اجازه‌ی تلاش دوباره
      throw e;
    });
  }
  return g.__pgReady;
}

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ready();
  const started = Date.now();
  try {
    return (await pool().query(text, params)).rows as T[];
  } finally {
    const ms = Date.now() - started;
    if (ms > 500) console.warn(`[pg] slow query ${ms}ms: ${text.replace(/\s+/g, " ").trim().slice(0, 160)}`);
  }
}

/* ---------- mapping ---------- */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d));

const toVehicle = (r: Row): Vehicle => ({
  id: r.id, brand: r.brand, model: r.model, modelYear: r.model_year, aedPrice: Number(r.aed_price),
  images: r.images ?? [], specifications: r.specifications ?? {}, mileage: r.mileage, engineCapacity: r.engine_capacity,
  fuelType: r.fuel_type, transmission: r.transmission, features: r.features ?? [], description: r.description ?? "",
  status: r.status, isPublished: r.is_published, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});
const toFee = (r: Row): ImportFee => ({
  id: r.id, name: r.name, type: r.type, value: Number(r.value), currency: r.currency, isEnabled: r.is_enabled,
  description: r.description ?? "", createdAt: iso(r.created_at),
});
const toRequest = (r: Row): ConsultationRequest => ({
  id: r.id, name: r.name, phone: r.phone, vehicleId: r.vehicle_id, vehicleTitle: r.vehicle_title,
  vehicleSourceUrl: r.vehicle_source_url ?? null,
  message: r.message ?? "", status: r.status, submittedAt: iso(r.submitted_at),
});
const toTransportRequest = (r: Row): TransportRequest => ({
  id: r.id, carModel: r.car_model, modelYear: Number(r.model_year), condition: r.condition,
  city: r.city, feeAed: Number(r.fee_aed), ownerName: r.owner_name, ownerPhone: r.owner_phone,
  status: r.status, submittedAt: iso(r.submitted_at),
});
const toSeoPage = (r: Row): SeoPageSetting => ({
  path: r.path, title: r.title ?? "", description: r.description ?? "", keywords: r.keywords ?? "",
  ogImage: r.og_image ?? "", canonical: r.canonical ?? "", noindex: r.noindex === true, updatedAt: iso(r.updated_at),
});
const toTracked = (r: Row): TrackedVehicle => ({
  id: r.id, rowNumber: Number(r.row_number), carName: r.car_name, chassisSuffix: r.chassis_suffix,
  ownerName: r.owner_name, ownerPhone: r.owner_phone, status: r.status,
  createdAt: iso(r.created_at), updatedAt: iso(r.updated_at),
});

async function insertVehicle(v: VehicleInput): Promise<Vehicle> {
  const res = await pool().query(
    `INSERT INTO vehicles (brand,model,model_year,aed_price,images,specifications,mileage,engine_capacity,fuel_type,transmission,features,description,status,is_published)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [v.brand, v.model, v.modelYear, v.aedPrice, v.images, JSON.stringify(v.specifications ?? {}), v.mileage, v.engineCapacity,
      v.fuelType, v.transmission, v.features, v.description, v.status, v.isPublished],
  );
  return toVehicle(res.rows[0]);
}

const VEHICLE_COLUMNS: Record<string, string> = {
  brand: "brand", model: "model", modelYear: "model_year", aedPrice: "aed_price", images: "images",
  specifications: "specifications", mileage: "mileage", engineCapacity: "engine_capacity", fuelType: "fuel_type",
  transmission: "transmission", features: "features", description: "description", status: "status", isPublished: "is_published",
};
const FEE_COLUMNS: Record<string, string> = {
  name: "name", type: "type", value: "value", currency: "currency", isEnabled: "is_enabled", description: "description",
};
const TRACKED_COLUMNS: Record<string, string> = {
  rowNumber: "row_number", carName: "car_name", chassisSuffix: "chassis_suffix",
  ownerName: "owner_name", ownerPhone: "owner_phone", status: "status",
};

function buildUpdate(patch: Record<string, unknown>, columns: Record<string, string>, extra = ""): { set: string; values: unknown[] } | null {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, col] of Object.entries(columns)) {
    if (patch[k] === undefined) continue;
    values.push(k === "specifications" ? JSON.stringify(patch[k]) : patch[k]);
    sets.push(`${col} = $${values.length}`);
  }
  if (sets.length === 0) return null;
  return { set: sets.join(", ") + extra, values };
}

const SORT_SQL: Record<string, string> = {
  newest: "created_at DESC",
  price_asc: "aed_price ASC, created_at DESC",
  price_desc: "aed_price DESC, created_at DESC",
  year_desc: "model_year DESC, created_at DESC",
  mileage_asc: "mileage ASC, created_at DESC",
};
const TRACKED_SORT: Record<string, string> = {
  row_asc: "row_number ASC, created_at DESC",
  row_desc: "row_number DESC, created_at DESC",
  newest: "created_at DESC",
  oldest: "created_at ASC",
};

const UUID_RE = /^[0-9a-f-]{36}$/i;
/** فرار دادن نویسه‌های ویژه‌ی LIKE تا جستجو دقیقا همان متن کاربر را پیدا کند */
const likeTerm = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

async function getKv<T>(key: string, fallback: T): Promise<T> {
  const rows = await q<{ value: T }>("SELECT value FROM app_kv WHERE key = $1", [key]);
  return rows[0] ? { ...fallback, ...rows[0].value } : fallback;
}
async function setKv<T extends object>(key: string, value: T): Promise<void> {
  await q("INSERT INTO app_kv (key, value, updated_at) VALUES ($1,$2,NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()", [key, JSON.stringify(value)]);
}

/* ---------- تجمیع آمار بازدید ---------- */

async function countsBetween(from: string, to: string): Promise<AnalyticsCounts> {
  const rows = await q<Row>(
    `SELECT
       COUNT(*)::int AS page_views,
       COUNT(DISTINCT visitor_id)::int AS visitors,
       COUNT(DISTINCT session_id)::int AS sessions,
       COUNT(DISTINCT visitor_id) FILTER (WHERE is_new_visitor)::int AS new_users,
       COUNT(DISTINCT visitor_id) FILTER (WHERE NOT is_new_visitor)::int AS returning_users
     FROM analytics_events
     WHERE NOT is_bot AND NOT is_admin AND day BETWEEN $1::date AND $2::date`,
    [from, to],
  );
  const r = rows[0] ?? {};
  return {
    pageViews: Number(r.page_views ?? 0),
    visitors: Number(r.visitors ?? 0),
    sessions: Number(r.sessions ?? 0),
    newUsers: Number(r.new_users ?? 0),
    returningUsers: Number(r.returning_users ?? 0),
  };
}

/** ستون‌های مجاز برای تجمیع (هیچ ورودی کاربری داخل SQL نمی‌رود) */
async function bucketOf(column: "source" | "device" | "browser" | "os", from: string, to: string): Promise<AnalyticsBucket[]> {
  const rows = await q<Row>(
    `SELECT ${column} AS key, COUNT(DISTINCT visitor_id)::int AS value
     FROM analytics_events
     WHERE NOT is_bot AND NOT is_admin AND day BETWEEN $1::date AND $2::date AND ${column} <> ''
     GROUP BY 1 ORDER BY value DESC`,
    [from, to],
  );
  return rows.map((r) => ({ key: String(r.key), value: Number(r.value) }));
}

function fmtSqlNum(n: number | string | undefined): undefined | string {
  if (n === undefined || n === null) return undefined;
  const num = typeof n === "string" ? Number(n) : n;
  if (Number.isFinite(num)) return String(num);
  return String(n).trim();
}

export const pgStore: Store = {
  async listVehicles(query: VehicleQuery = {}) {
    const where: string[] = [];
    const p: unknown[] = [];
    const add = (sql: string, val: unknown) => { p.push(val); where.push(sql.replace("?", `$${p.length}`)); };
    // خودروی ۱ درهمی داده‌ی خراب است و در سایت نمایش داده نمی‌شود
    if (query.publishedOnly) {
      where.push("is_published = true");
      where.push("aed_price > 1");
    }
    if (query.brand) add("brand = ?", query.brand);
    if (query.fuelType) add("fuel_type = ?", query.fuelType);
    if (query.transmission) add("transmission = ?", query.transmission);
    if (query.status) add("status = ?", query.status);
    if (query.yearMin) { const v = fmtSqlNum(query.yearMin); if (v !== undefined) add("model_year >= ?", v); }
    if (query.yearMax) { const v = fmtSqlNum(query.yearMax); if (v !== undefined) add("model_year <= ?", v); }
    if (query.yearOnly) where.push("model_year >= 2022");
    if (query.priceMin) { const v = fmtSqlNum(query.priceMin); if (v !== undefined) add("aed_price >= ?", v); }
    if (query.priceMax) { const v = fmtSqlNum(query.priceMax); if (v !== undefined) add("aed_price <= ?", v); }
    if (query.search?.trim()) {
      const term = query.search.trim();
      p.push(`%${term.replace(/[%_\\]/g, "\\$&")}%`);
      const sql = `(brand ILIKE $${p.length} OR model ILIKE $${p.length} OR description ILIKE $${p.length})`;
      where.push(sql);
    }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const order = SORT_SQL[query.sort ?? "newest"] ?? SORT_SQL.newest;
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 500);
    const offset = Math.max(query.offset ?? 0, 0);
    const [items, count] = await Promise.all([
      q<Row>(`SELECT * FROM vehicles ${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, p),
      q<Row>(`SELECT COUNT(*)::int AS n FROM vehicles ${w}`, p),
    ]);
    return { items: items.map(toVehicle), total: count[0]?.n ?? 0 };
  },
  async getVehicle(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await q<Row>("SELECT * FROM vehicles WHERE id = $1", [id]);
    return rows[0] ? toVehicle(rows[0]) : null;
  },
  async getPublicVehicle(id) {
    const v = await this.getVehicle(id);
    return v && v.isPublished && !hasBrokenPrice(v.aedPrice) ? v : null;
  },
  async createVehicle(input) {
    await ready();
    const created = await insertVehicle(input);
    invalidate("brands:");
    invalidate("stats:");
    return created;
  },
  async ping() {
    await q("SELECT 1");
    return true;
  },
  async updateVehicle(id, patch) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const u = buildUpdate(patch as Record<string, unknown>, VEHICLE_COLUMNS, ", updated_at = NOW()");
    if (!u) return this.getVehicle(id);
    const rows = await q<Row>(`UPDATE vehicles SET ${u.set} WHERE id = $${u.values.length + 1} RETURNING *`, [...u.values, id]);
    invalidate("brands:");
    invalidate("stats:");
    return rows[0] ? toVehicle(rows[0]) : null;
  },
  async deleteVehicle(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const rows = await q("DELETE FROM vehicles WHERE id = $1 RETURNING id", [id]);
    invalidate("brands:");
    invalidate("stats:");
    return rows.length > 0;
  },
  async listBrands(publishedOnly) {
    return cached(`brands:${publishedOnly}`, 60_000, async () => {
      const rows = await q<Row>(`SELECT DISTINCT brand FROM vehicles ${publishedOnly ? "WHERE is_published = true AND aed_price > 1" : ""}`);
      return rows.map((r) => r.brand as string).sort((a, b) => a.localeCompare(b, "fa"));
    });
  },
  async listByExternalIds(ids) {
    if (!ids.length) return [];
    const rows = await q<Row>("SELECT * FROM vehicles WHERE specifications->>'externalId' = ANY($1::text[])", [ids.map(String)]);
    return rows.map(toVehicle);
  },

  async getRate(): Promise<ExchangeRate> {
    // نرخ ارز پرارجاع‌ترین داده‌ی سایت است و در هر بازدید چند بار خوانده می‌شود؛
    // ۵ ثانیه کش کافی است تا همیشه عملاً «لحظه‌ای» بماند و بار دیتابیس را حذف کند.
    return cached("rate:current", 5_000, async () => {
      const rows = await q<Row>("SELECT * FROM exchange_rates ORDER BY last_updated DESC LIMIT 1");
      const r = rows[0];
      return r
        ? { rate: Number(r.rate), source: r.source, isManual: r.is_manual, lastUpdated: iso(r.last_updated) }
        : { rate: 0, source: "تنظیم نشده", isManual: true, lastUpdated: new Date().toISOString() };
    });
  },
  async setRate(rate, source, isManual) {
    const rows = await q<Row>("INSERT INTO exchange_rates (rate, source, is_manual) VALUES ($1,$2,$3) RETURNING *", [rate, source, isManual]);
    invalidate("rate:");
    const r = rows[0];
    return { rate: Number(r.rate), source: r.source, isManual: r.is_manual, lastUpdated: iso(r.last_updated) };
  },

  async listFees() {
    return cached("fees:all", 60_000, async () =>
      (await q<Row>("SELECT * FROM import_fees ORDER BY created_at ASC")).map(toFee),
    );
  },
  async createFee(f: ImportFeeInput) {
    const rows = await q<Row>(
      "INSERT INTO import_fees (name,type,value,currency,is_enabled,description) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
      [f.name, f.type, f.value, f.currency, f.isEnabled, f.description],
    );
    invalidate("fees:");
    return toFee(rows[0]);
  },
  async updateFee(id, patch) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const u = buildUpdate(patch as Record<string, unknown>, FEE_COLUMNS);
    if (!u) return (await this.listFees()).find((f) => f.id === id) ?? null;
    const rows = await q<Row>(`UPDATE import_fees SET ${u.set} WHERE id = $${u.values.length + 1} RETURNING *`, [...u.values, id]);
    invalidate("fees:");
    return rows[0] ? toFee(rows[0]) : null;
  },
  async deleteFee(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const done = (await q("DELETE FROM import_fees WHERE id = $1 RETURNING id", [id])).length > 0;
    invalidate("fees:");
    return done;
  },

  async listRequests() {
    const rows = await q<Row>(
      "SELECT cr.*, v.specifications->>'sourceUrl' AS vehicle_source_url FROM consultation_requests cr LEFT JOIN vehicles v ON v.id = cr.vehicle_id ORDER BY cr.submitted_at DESC"
    );
    return rows.map(toRequest);
  },
  async createRequest(input: ConsultationInput) {
    const vehicle = input.vehicleId ? await this.getVehicle(input.vehicleId) : null;
    const rows = await q<Row>(
      "INSERT INTO consultation_requests (name, phone, vehicle_id, vehicle_title, message) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [input.name, input.phone, vehicle?.id ?? null, vehicle ? vehicleTitle(vehicle) : null, input.message ?? ""],
    );
    invalidate("stats:");
    const r = toRequest(rows[0]);
    r.vehicleSourceUrl = vehicle ? (String(vehicle.specifications?.sourceUrl ?? "") || null) : null;
    return r;
  },
  async updateRequestStatus(id, status: RequestStatus) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await q<Row>(
      "UPDATE consultation_requests SET status = $1 WHERE id = $2 RETURNING *",
      [status, id],
    );
    if (!rows[0]) return null;
    const enriched = await q<Row>(
      "SELECT cr.*, v.specifications->>'sourceUrl' AS vehicle_source_url FROM consultation_requests cr LEFT JOIN vehicles v ON v.id = cr.vehicle_id WHERE cr.id = $1",
      [id],
    );
    invalidate("stats:");
    return enriched[0] ? toRequest(enriched[0]) : toRequest(rows[0]);
  },
  async deleteRequest(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const done = (await q("DELETE FROM consultation_requests WHERE id = $1 RETURNING id", [id])).length > 0;
    invalidate("stats:");
    return done;
  },

  async listTransportRequests() {
    const rows = await q<Row>("SELECT * FROM transport_requests ORDER BY submitted_at DESC");
    return rows.map(toTransportRequest);
  },
  async createTransportRequest(input: TransportRequestInput) {
    const rows = await q<Row>(
      "INSERT INTO transport_requests (car_model, model_year, condition, city, fee_aed, owner_name, owner_phone) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [input.carModel, input.modelYear, input.condition, input.city, input.feeAed, input.ownerName, input.ownerPhone],
    );
    invalidate("stats:");
    return toTransportRequest(rows[0]);
  },
  async updateTransportRequestStatus(id, status: RequestStatus) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await q<Row>("UPDATE transport_requests SET status = $1 WHERE id = $2 RETURNING *", [status, id]);
    invalidate("stats:");
    return rows[0] ? toTransportRequest(rows[0]) : null;
  },
  async deleteTransportRequest(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
    const done = (await q("DELETE FROM transport_requests WHERE id = $1 RETURNING id", [id])).length > 0;
    invalidate("stats:");
    return done;
  },

  async getSettings(): Promise<SiteSettings> {
    return cached("settings:site", 60_000, () => getKv("settings", { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() }));
  },
  async saveSettings(patch) {
    const merged = { ...(await this.getSettings()), ...patch, updatedAt: new Date().toISOString() };
    await setKv("settings", merged);
    invalidate("settings:");
    return merged;
  },

  async getImportSettings(): Promise<ImportSettings> {
    return getKv("import_settings", { ...DEFAULT_IMPORT_SETTINGS });
  },
  async saveImportSettings(patch) {
    const merged = { ...(await this.getImportSettings()), ...patch };
    await setKv("import_settings", merged);
    return merged;
  },

  async listTrackedVehicles(query: TrackedVehicleQuery = {}) {
    const where: string[] = [];
    const p: unknown[] = [];
    const add = (sql: string, val: unknown) => { p.push(val); where.push(sql.replace("?", `$${p.length}`)); };
    if (query.status) add("status = ?", query.status);
    if (query.chassis?.trim()) { p.push(likeTerm(query.chassis.trim())); where.push(`chassis_suffix LIKE $${p.length}`); }
    if (query.search?.trim()) {
      p.push(likeTerm(query.search.trim()));
      where.push(`(car_name ILIKE $${p.length} OR owner_name ILIKE $${p.length})`);
    }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const order = TRACKED_SORT[query.sort ?? "row_asc"] ?? TRACKED_SORT.row_asc;
    const limit = Math.min(Math.max(query.limit ?? 20, 1), 5000);
    const offset = Math.max(query.offset ?? 0, 0);
    const [items, count] = await Promise.all([
      q<Row>(`SELECT * FROM tracked_vehicles ${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, p),
      q<Row>(`SELECT COUNT(*)::int AS n FROM tracked_vehicles ${w}`, p),
    ]);
    return { items: items.map(toTracked), total: count[0]?.n ?? 0 };
  },
  async getTrackedVehicle(id) {
    if (!UUID_RE.test(id)) return null;
    const rows = await q<Row>("SELECT * FROM tracked_vehicles WHERE id = $1", [id]);
    return rows[0] ? toTracked(rows[0]) : null;
  },
  async createTrackedVehicle(input: TrackedVehicleInput) {
    const rowNumber = input.rowNumber || (await this.nextTrackedRow());
    const rows = await q<Row>(
      `INSERT INTO tracked_vehicles (row_number,car_name,chassis_suffix,owner_name,owner_phone,status)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [rowNumber, input.carName, input.chassisSuffix, input.ownerName, input.ownerPhone, input.status],
    );
    return toTracked(rows[0]);
  },
  async updateTrackedVehicle(id, patch) {
    if (!UUID_RE.test(id)) return null;
    const u = buildUpdate(patch as Record<string, unknown>, TRACKED_COLUMNS, ", updated_at = NOW()");
    if (!u) return this.getTrackedVehicle(id);
    const rows = await q<Row>(`UPDATE tracked_vehicles SET ${u.set} WHERE id = $${u.values.length + 1} RETURNING *`, [...u.values, id]);
    return rows[0] ? toTracked(rows[0]) : null;
  },
  async deleteTrackedVehicle(id) {
    if (!UUID_RE.test(id)) return false;
    return (await q("DELETE FROM tracked_vehicles WHERE id = $1 RETURNING id", [id])).length > 0;
  },
  async findTrackedBySuffix(suffix) {
    const key = suffix.trim();
    return (await q<Row>(
      "SELECT * FROM tracked_vehicles WHERE chassis_suffix = $1 OR chassis_suffix LIKE '%' || $1 OR $1 LIKE '%' || chassis_suffix ORDER BY row_number ASC",
      [key],
    )).map(toTracked);
  },
  async nextTrackedRow() {
    const rows = await q<Row>("SELECT COALESCE(MAX(row_number), 0) + 1 AS n FROM tracked_vehicles");
    return Number(rows[0]?.n ?? 1);
  },

  async stats() {
    // آمار صفحهٔ اصلی لازم نیست دقیق تا ثانیه باشد؛ ۳۰ ثانیه کفایت می‌کند و
    // چهار شمارش سنگین را از مسیر هر بازدید حذف می‌کند.
    return cached("stats:site", 30_000, async () => {
      const rows = await q<Row>(`SELECT
        (SELECT COUNT(*)::int FROM vehicles) AS vehicles,
        (SELECT COUNT(*)::int FROM vehicles WHERE is_published AND aed_price > 1) AS published,
        (SELECT COUNT(*)::int FROM consultation_requests) AS requests,
        (SELECT COUNT(*)::int FROM consultation_requests WHERE status = 'pending') AS pending`);
      const r = rows[0];
      return { vehicles: r.vehicles, published: r.published, requests: r.requests, pendingRequests: r.pending };
    });
  },

  /* ---------- آمار بازدید ---------- */
  async recordAnalyticsEvent(event) {
    const rows = await q<Row>(
      `INSERT INTO analytics_events
         (id,occurred_at,day,path,title,source,referrer_host,device,os,browser,session_id,visitor_id,is_new_visitor,is_bot,is_admin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [
        event.id, event.occurredAt, event.day, event.path, event.title, event.source, event.referrerHost, event.device,
        event.os, event.browser, event.sessionId, event.visitorId, event.isNewVisitor, event.isBot, event.isAdmin,
      ],
    );
    return rows.length > 0;
  },

  async analyticsAggregate({ from, to, previousFrom, previousTo }) {
    const [totals, previous, dailyRows, pageRows, sources, devices, browsers, operatingSystems, excludedRows] = await Promise.all([
      countsBetween(from, to),
      countsBetween(previousFrom, previousTo),
      q<Row>(
        `SELECT day::text AS date,
           COUNT(*)::int AS page_views,
           COUNT(DISTINCT visitor_id)::int AS visitors,
           COUNT(DISTINCT session_id)::int AS sessions,
           COUNT(DISTINCT visitor_id) FILTER (WHERE is_new_visitor)::int AS new_users,
           COUNT(DISTINCT visitor_id) FILTER (WHERE NOT is_new_visitor)::int AS returning_users
         FROM analytics_events
         WHERE NOT is_bot AND NOT is_admin AND day BETWEEN $1::date AND $2::date
         GROUP BY day ORDER BY day`,
        [from, to],
      ),
      q<Row>(
        `SELECT path, COUNT(*)::int AS page_views, COUNT(DISTINCT visitor_id)::int AS visitors,
           COALESCE(mode() WITHIN GROUP (ORDER BY NULLIF(title,'')), path) AS title
         FROM analytics_events
         WHERE NOT is_bot AND NOT is_admin AND day BETWEEN $1::date AND $2::date
         GROUP BY path ORDER BY page_views DESC LIMIT 50`,
        [from, to],
      ),
      bucketOf("source", from, to),
      bucketOf("device", from, to),
      bucketOf("browser", from, to),
      bucketOf("os", from, to),
      q<Row>(
        `SELECT
           COUNT(*) FILTER (WHERE is_bot)::int AS bots,
           COUNT(*) FILTER (WHERE is_admin)::int AS admins
         FROM analytics_events WHERE day BETWEEN $1::date AND $2::date`,
        [from, to],
      ),
    ]);

    const aggregate: AnalyticsAggregate = {
      ...emptyAggregate(from, to),
      totals,
      previous,
      daily: fillDaily(
        dailyRows.map((r) => ({
          date: String(r.date),
          pageViews: Number(r.page_views),
          visitors: Number(r.visitors),
          sessions: Number(r.sessions),
          newUsers: Number(r.new_users),
          returningUsers: Number(r.returning_users),
        })),
        from,
        to,
      ),
      topPages: pageRows.map((r) => ({
        path: String(r.path),
        title: String(r.title ?? r.path),
        pageViews: Number(r.page_views),
        visitors: Number(r.visitors),
      })),
      sources,
      devices,
      browsers,
      operatingSystems,
      excluded: { bots: Number(excludedRows[0]?.bots ?? 0), admins: Number(excludedRows[0]?.admins ?? 0) },
    };
    return aggregate;
  },

  async analyticsRealtime(): Promise<AnalyticsRealtime> {
    const [rows, live] = await Promise.all([
      q<Row>(
        `SELECT
           (SELECT COUNT(DISTINCT visitor_id)::int FROM analytics_events WHERE NOT is_bot AND NOT is_admin AND occurred_at >= NOW() - INTERVAL '5 minutes') AS active5,
           (SELECT COUNT(DISTINCT visitor_id)::int FROM analytics_events WHERE NOT is_bot AND NOT is_admin AND occurred_at >= NOW() - INTERVAL '30 minutes') AS active30,
           (SELECT COUNT(*)::int FROM analytics_events WHERE NOT is_bot AND NOT is_admin AND occurred_at >= NOW() - INTERVAL '5 minutes') AS pv5,
           (SELECT COUNT(*)::int FROM analytics_events WHERE NOT is_bot AND NOT is_admin AND occurred_at >= NOW() - INTERVAL '30 minutes') AS pv30`,
      ),
      q<Row>(
        `SELECT path, COUNT(DISTINCT visitor_id)::int AS viewers
         FROM analytics_events
         WHERE NOT is_bot AND NOT is_admin AND occurred_at >= NOW() - INTERVAL '5 minutes'
         GROUP BY path ORDER BY viewers DESC LIMIT 8`,
      ),
    ]);
    const r = rows[0] ?? {};
    return {
      active5: Number(r.active5 ?? 0),
      active30: Number(r.active30 ?? 0),
      pageViews5: Number(r.pv5 ?? 0),
      pageViews30: Number(r.pv30 ?? 0),
      livePages: live.map((x) => ({ path: String(x.path), viewers: Number(x.viewers) })),
      updatedAt: new Date().toISOString(),
    };
  },

  /* ---------- سئو ---------- */
  async listSeoPages() {
    const rows = await q<Row>("SELECT * FROM seo_pages ORDER BY path ASC");
    return rows.map(toSeoPage);
  },
  async getSeoPage(path) {
    return cached(`seo:page:${path}`, 60_000, async () => {
      const rows = await q<Row>("SELECT * FROM seo_pages WHERE path = $1", [path]);
      return rows[0] ? toSeoPage(rows[0]) : null;
    });
  },
  async saveSeoPage(input: SeoPageInput) {
    const rows = await q<Row>(
      `INSERT INTO seo_pages (path,title,description,keywords,og_image,canonical,noindex,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
       ON CONFLICT (path) DO UPDATE SET
         title = EXCLUDED.title, description = EXCLUDED.description, keywords = EXCLUDED.keywords,
         og_image = EXCLUDED.og_image, canonical = EXCLUDED.canonical, noindex = EXCLUDED.noindex, updated_at = NOW()
       RETURNING *`,
      [input.path, input.title, input.description, input.keywords, input.ogImage, input.canonical, input.noindex],
    );
    invalidate("seo:");
    return toSeoPage(rows[0]);
  },
  async deleteSeoPage(path) {
    const done = (await q("DELETE FROM seo_pages WHERE path = $1 RETURNING path", [path])).length > 0;
    invalidate("seo:");
    return done;
  },

  async getSeoIntegrations(): Promise<SeoIntegrations> {
    return getKv("seo_integrations", { ...DEFAULT_SEO_INTEGRATIONS, updatedAt: new Date().toISOString() });
  },
  async saveSeoIntegrations(patch) {
    const merged = { ...(await this.getSeoIntegrations()), ...patch, updatedAt: new Date().toISOString() };
    await setKv("seo_integrations", merged);
    return merged;
  },
};
