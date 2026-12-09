import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type {
  AnalyticsAggregate, AnalyticsBucket, AnalyticsCounts, AnalyticsEvent, AnalyticsRealtime,
  ConsultationInput, ConsultationRequest, ExchangeRate, ImportFee, ImportFeeInput, ImportSettings,
  RequestStatus, SeoIntegrations, SeoPageInput, SeoPageSetting, SiteSettings,
  TrackedVehicle, TrackedVehicleInput, TrackedVehicleQuery,
  TransportRequest, TransportRequestInput, Vehicle, VehicleInput, VehicleQuery,
} from "../types";
import { emptyAggregate, fillDaily } from "../analytics";
import { applyTrackedQuery, applyVehicleQuery, DEFAULT_IMPORT_SETTINGS, DEFAULT_SEO_INTEGRATIONS, DEFAULT_SETTINGS, hasBrokenPrice, vehicleTitle, type Store } from "./store";
import { SEED_FEES, SEED_VEHICLES } from "./seed";

interface DbFile {
  vehicles: Vehicle[];
  fees: ImportFee[];
  requests: ConsultationRequest[];
  transportRequests: TransportRequest[];
  rate: ExchangeRate;
  settings: SiteSettings;
  importSettings: ImportSettings;
  trackedVehicles: TrackedVehicle[];
  analyticsEvents: AnalyticsEvent[];
  seoPages: SeoPageSetting[];
  seoIntegrations: SeoIntegrations;
}

const FILE = path.join(process.cwd(), ".data", "db.json");
const g = globalThis as unknown as { __jsonLock?: Promise<unknown> };

const now = () => new Date().toISOString();

function seed(): DbFile {
  const t = now();
  return {
    vehicles: SEED_VEHICLES.map((v, i) => ({
      ...v,
      id: randomUUID(),
      createdAt: new Date(Date.now() - i * 3_600_000).toISOString(),
      updatedAt: t,
    })),
    fees: SEED_FEES.map((f) => ({ ...f, id: randomUUID(), createdAt: t })),
    requests: [],
    transportRequests: [],
    rate: { rate: 17000, source: "مقدار نمونه (دستی)", isManual: true, lastUpdated: t },
    settings: { ...DEFAULT_SETTINGS, updatedAt: t },
    importSettings: { ...DEFAULT_IMPORT_SETTINGS },
    trackedVehicles: [],
    analyticsEvents: [],
    seoPages: [],
    seoIntegrations: { ...DEFAULT_SEO_INTEGRATIONS, updatedAt: t },
  };
}

/** فایل‌های ساخته‌شده با نسخه‌های قبلی، آرایه‌ی خودروهای قابل استعلام را ندارند. */
function normalize(db: DbFile): DbFile {
  if (!Array.isArray(db.trackedVehicles)) db.trackedVehicles = [];
  if (!Array.isArray(db.transportRequests)) db.transportRequests = [];
  if (!Array.isArray(db.analyticsEvents)) db.analyticsEvents = [];
  if (!Array.isArray(db.seoPages)) db.seoPages = [];
  if (!db.seoIntegrations || typeof db.seoIntegrations !== "object") {
    db.seoIntegrations = { ...DEFAULT_SEO_INTEGRATIONS, updatedAt: now() };
  } else {
    db.seoIntegrations = { ...DEFAULT_SEO_INTEGRATIONS, ...db.seoIntegrations, updatedAt: db.seoIntegrations.updatedAt ?? now() };
  }
  return db;
}

/* ---------- تجمیع آمار (برای ذخیره‌ساز فایل) ---------- */

function countsOf(events: AnalyticsEvent[]): AnalyticsCounts {
  const visitors = new Set<string>();
  const sessions = new Set<string>();
  const fresh = new Set<string>();
  const returning = new Set<string>();
  for (const e of events) {
    visitors.add(e.visitorId);
    sessions.add(e.sessionId);
    if (e.isNewVisitor) fresh.add(e.visitorId);
    else returning.add(e.visitorId);
  }
  return { visitors: visitors.size, pageViews: events.length, sessions: sessions.size, newUsers: fresh.size, returningUsers: returning.size };
}

function bucketsOf(events: AnalyticsEvent[], pick: (e: AnalyticsEvent) => string): AnalyticsBucket[] {
  const map = new Map<string, Set<string>>();
  for (const e of events) {
    const key = pick(e);
    if (!key) continue;
    const set = map.get(key) ?? new Set<string>();
    set.add(e.visitorId);
    map.set(key, set);
  }
  return [...map.entries()].map(([key, set]) => ({ key, value: set.size })).sort((a, b) => b.value - a.value);
}

function pagesOf(events: AnalyticsEvent[]) {
  const map = new Map<string, { pageViews: number; visitors: Set<string>; titles: Map<string, number> }>();
  for (const e of events) {
    const entry = map.get(e.path) ?? { pageViews: 0, visitors: new Set<string>(), titles: new Map<string, number>() };
    entry.pageViews += 1;
    entry.visitors.add(e.visitorId);
    if (e.title) entry.titles.set(e.title, (entry.titles.get(e.title) ?? 0) + 1);
    map.set(e.path, entry);
  }
  return [...map.entries()]
    .map(([path, entry]) => ({
      path,
      title: [...entry.titles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? path,
      pageViews: entry.pageViews,
      visitors: entry.visitors.size,
    }))
    .sort((a, b) => b.pageViews - a.pageViews)
    .slice(0, 50);
}

async function readRaw(): Promise<DbFile | null> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8")) as DbFile;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    // فایل خراب است: نسخه‌ی پشتیبان بگیر و از نو بساز
    try { await fs.rename(FILE, `${FILE}.corrupt-${Date.now()}`); } catch {}
    return null;
  }
}

async function write(db: DbFile): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await fs.rename(tmp, FILE);
}

/** همه‌ی عملیات‌های نوشتن (و ساخت اولیه) پشت‌سرهم اجرا می‌شوند تا داده‌ای گم نشود. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = (g.__jsonLock ?? Promise.resolve()).then(fn, fn);
  g.__jsonLock = next.catch(() => undefined);
  return next;
}

async function read(): Promise<DbFile> {
  const existing = await readRaw();
  if (existing) return normalize(existing);
  return locked(async () => {
    const again = await readRaw();
    if (again) return normalize(again);
    const fresh = seed();
    await write(fresh);
    return fresh;
  });
}

function mutate<T>(fn: (db: DbFile) => T | Promise<T>): Promise<T> {
  return locked(async () => {
    const db = normalize((await readRaw()) ?? seed());
    const result = await fn(db);
    await write(db);
    return result;
  });
}

export const jsonStore: Store = {
  async listVehicles(q: VehicleQuery = {}) {
    return applyVehicleQuery((await read()).vehicles, q);
  },
  async getVehicle(id) {
    return (await read()).vehicles.find((v) => v.id === id) ?? null;
  },
  async getPublicVehicle(id) {
    const v = (await read()).vehicles.find((x) => x.id === id) ?? null;
    return v && v.isPublished && !hasBrokenPrice(v.aedPrice) ? v : null;
  },
  createVehicle: (input: VehicleInput) =>
    mutate((db) => {
      const v: Vehicle = { ...input, id: randomUUID(), createdAt: now(), updatedAt: now() };
      db.vehicles.unshift(v);
      return v;
    }),
  updateVehicle: (id, patch) =>
    mutate((db) => {
      const i = db.vehicles.findIndex((v) => v.id === id);
      if (i < 0) return null;
      db.vehicles[i] = { ...db.vehicles[i], ...patch, id, updatedAt: now() };
      return db.vehicles[i];
    }),
  deleteVehicle: (id) =>
    mutate((db) => {
      const before = db.vehicles.length;
      db.vehicles = db.vehicles.filter((v) => v.id !== id);
      db.requests = db.requests.map((r) => (r.vehicleId === id ? { ...r, vehicleId: null } : r));
      return db.vehicles.length < before;
    }),
  async listBrands(publishedOnly) {
    const set = new Set((await read()).vehicles.filter((v) => !publishedOnly || (v.isPublished && !hasBrokenPrice(v.aedPrice))).map((v) => v.brand));
    return [...set].sort((a, b) => a.localeCompare(b, "fa"));
  },
  async listByExternalIds(ids) {
    if (!ids.length) return [];
    const set = new Set(ids.map(String));
    return (await read()).vehicles.filter((v) => set.has(String(v.specifications.externalId ?? "")));
  },

  async getRate() {
    return (await read()).rate;
  },
  setRate: (rate, source, isManual) =>
    mutate((db) => {
      db.rate = { rate, source, isManual, lastUpdated: now() };
      return db.rate;
    }),

  async listFees() {
    return (await read()).fees;
  },
  createFee: (input: ImportFeeInput) =>
    mutate((db) => {
      const f: ImportFee = { ...input, id: randomUUID(), createdAt: now() };
      db.fees.push(f);
      return f;
    }),
  updateFee: (id, patch) =>
    mutate((db) => {
      const i = db.fees.findIndex((f) => f.id === id);
      if (i < 0) return null;
      db.fees[i] = { ...db.fees[i], ...patch, id };
      return db.fees[i];
    }),
  deleteFee: (id) =>
    mutate((db) => {
      const before = db.fees.length;
      db.fees = db.fees.filter((f) => f.id !== id);
      return db.fees.length < before;
    }),

  async listRequests() {
    const db = await read();
    const byId = new Map(db.vehicles.map((v) => [v.id, v]));
    return [...db.requests]
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .map((r) => ({
        ...r,
        vehicleSourceUrl: r.vehicleId ? (byId.get(r.vehicleId)?.specifications?.sourceUrl ? String(byId.get(r.vehicleId)!.specifications.sourceUrl) : null) : null,
      }));
  },
  createRequest: (input: ConsultationInput) =>
    mutate((db) => {
      const vehicle = input.vehicleId ? db.vehicles.find((v) => v.id === input.vehicleId) : undefined;
      const r: ConsultationRequest = {
        id: randomUUID(),
        name: input.name,
        phone: input.phone,
        message: input.message ?? "",
        vehicleId: vehicle?.id ?? null,
        vehicleTitle: vehicle ? vehicleTitle(vehicle) : null,
        vehicleSourceUrl: vehicle ? (String(vehicle.specifications?.sourceUrl ?? "") || null) : null,
        status: "pending",
        submittedAt: now(),
      };
      db.requests.unshift(r);
      return r;
    }),
  updateRequestStatus: (id, status: RequestStatus) =>
    mutate((db) => {
      const r = db.requests.find((x) => x.id === id);
      if (!r) return null;
      r.status = status;
      if (r.vehicleSourceUrl === undefined) {
        const v = r.vehicleId ? db.vehicles.find((x) => x.id === r.vehicleId) : undefined;
        r.vehicleSourceUrl = v ? (String(v.specifications?.sourceUrl ?? "") || null) : null;
      }
      return r;
    }),
  deleteRequest: (id) =>
    mutate((db) => {
      const before = db.requests.length;
      db.requests = db.requests.filter((r) => r.id !== id);
      return db.requests.length < before;
    }),

  async listTransportRequests() {
    return [...(await read()).transportRequests].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  },
  createTransportRequest: (input: TransportRequestInput) =>
    mutate((db) => {
      const r: TransportRequest = {
        ...input,
        id: randomUUID(),
        status: "pending",
        submittedAt: now(),
      };
      db.transportRequests.unshift(r);
      return r;
    }),
  updateTransportRequestStatus: (id, status: RequestStatus) =>
    mutate((db) => {
      const r = db.transportRequests.find((x) => x.id === id);
      if (!r) return null;
      r.status = status;
      return r;
    }),
  deleteTransportRequest: (id) =>
    mutate((db) => {
      const before = db.transportRequests.length;
      db.transportRequests = db.transportRequests.filter((r) => r.id !== id);
      return db.transportRequests.length < before;
    }),

  async getSettings() {
    return { ...DEFAULT_SETTINGS, ...(await read()).settings };
  },
  saveSettings: (patch) =>
    mutate((db) => {
      db.settings = { ...DEFAULT_SETTINGS, ...db.settings, ...patch, updatedAt: now() };
      return db.settings;
    }),

  async getImportSettings() {
    return { ...DEFAULT_IMPORT_SETTINGS, ...(await read()).importSettings };
  },
  saveImportSettings: (patch) =>
    mutate((db) => {
      db.importSettings = { ...DEFAULT_IMPORT_SETTINGS, ...db.importSettings, ...patch };
      return db.importSettings;
    }),

  async listTrackedVehicles(q: TrackedVehicleQuery = {}) {
    return applyTrackedQuery((await read()).trackedVehicles, q);
  },
  async getTrackedVehicle(id) {
    return (await read()).trackedVehicles.find((v) => v.id === id) ?? null;
  },
  createTrackedVehicle: (input: TrackedVehicleInput) =>
    mutate((db) => {
      if (db.trackedVehicles.some((v) => v.chassisSuffix === input.chassisSuffix)) {
        throw new Error("این ۶ رقم شاسی قبلاً برای خودروی دیگری ثبت شده است.");
      }
      const rowNumber = input.rowNumber || db.trackedVehicles.reduce((m, v) => Math.max(m, v.rowNumber), 0) + 1;
      const v: TrackedVehicle = { ...input, rowNumber, id: randomUUID(), createdAt: now(), updatedAt: now() };
      db.trackedVehicles.push(v);
      return v;
    }),
  updateTrackedVehicle: (id, patch) =>
    mutate((db) => {
      const i = db.trackedVehicles.findIndex((v) => v.id === id);
      if (i < 0) return null;
      const next = { ...db.trackedVehicles[i], ...patch, id, updatedAt: now() };
      if (db.trackedVehicles.some((v) => v.id !== id && v.chassisSuffix === next.chassisSuffix)) {
        throw new Error("این ۶ رقم شاسی قبلاً برای خودروی دیگری ثبت شده است.");
      }
      db.trackedVehicles[i] = next;
      return next;
    }),
  deleteTrackedVehicle: (id) =>
    mutate((db) => {
      const before = db.trackedVehicles.length;
      db.trackedVehicles = db.trackedVehicles.filter((v) => v.id !== id);
      return db.trackedVehicles.length < before;
    }),
  async findTrackedBySuffix(suffix) {
    const key = suffix.trim();
    return (await read()).trackedVehicles.filter((v) => {
      const s = v.chassisSuffix;
      return s === key || s.endsWith(key) || key.endsWith(s);
    });
  },
  async nextTrackedRow() {
    return (await read()).trackedVehicles.reduce((m, v) => Math.max(m, v.rowNumber), 0) + 1;
  },

  async stats() {
    const db = await read();
    return {
      vehicles: db.vehicles.length,
      published: db.vehicles.filter((v) => v.isPublished && !hasBrokenPrice(v.aedPrice)).length,
      requests: db.requests.length,
      pendingRequests: db.requests.filter((r) => r.status === "pending").length,
    };
  },

  /* ---------- آمار بازدید ---------- */
  recordAnalyticsEvent: (event) =>
    mutate((db) => {
      // جلوگیری از ثبت تکراری همان رویداد (مثلاً ارسال دوباره توسط مرورگر)
      if (db.analyticsEvents.some((e) => e.id === event.id)) return false;
      db.analyticsEvents.push(event);
      return true;
    }),

  async analyticsAggregate({ from, to, previousFrom, previousTo }) {
    const all = (await read()).analyticsEvents;
    const inRange = (e: AnalyticsEvent, start: string, end: string) => e.day >= start && e.day <= end;
    const where = (start: string, end: string) => all.filter((e) => inRange(e, start, end));
    const real = where(from, to).filter((e) => !e.isBot && !e.isAdmin);
    const previous = where(previousFrom, previousTo).filter((e) => !e.isBot && !e.isAdmin);

    const perDay = new Map<string, AnalyticsEvent[]>();
    for (const e of real) {
      if (!perDay.has(e.day)) perDay.set(e.day, []);
      perDay.get(e.day)!.push(e);
    }

    const aggregate: AnalyticsAggregate = {
      ...emptyAggregate(from, to),
      totals: countsOf(real),
      previous: countsOf(previous),
      daily: fillDaily([...perDay.entries()].map(([date, list]) => ({ date, ...countsOf(list) })), from, to),
      topPages: pagesOf(real),
      sources: bucketsOf(real, (e) => e.source),
      devices: bucketsOf(real, (e) => e.device),
      browsers: bucketsOf(real, (e) => e.browser),
      operatingSystems: bucketsOf(real, (e) => e.os),
      excluded: {
        bots: where(from, to).filter((e) => e.isBot).length,
        admins: where(from, to).filter((e) => e.isAdmin).length,
      },
    };
    return aggregate;
  },

  async analyticsRealtime(): Promise<AnalyticsRealtime> {
    const cutoff5 = Date.now() - 5 * 60_000;
    const cutoff30 = Date.now() - 30 * 60_000;
    const real = (await read()).analyticsEvents.filter((e) => !e.isBot && !e.isAdmin);
    const last5 = real.filter((e) => Date.parse(e.occurredAt) >= cutoff5);
    const last30 = real.filter((e) => Date.parse(e.occurredAt) >= cutoff30);
    const perPath = new Map<string, Set<string>>();
    for (const e of last5) {
      const set = perPath.get(e.path) ?? new Set<string>();
      set.add(e.visitorId);
      perPath.set(e.path, set);
    }
    return {
      active5: new Set(last5.map((e) => e.visitorId)).size,
      active30: new Set(last30.map((e) => e.visitorId)).size,
      pageViews5: last5.length,
      pageViews30: last30.length,
      livePages: [...perPath.entries()]
        .map(([path, set]) => ({ path, viewers: set.size }))
        .sort((a, b) => b.viewers - a.viewers)
        .slice(0, 8),
      updatedAt: now(),
    };
  },

  /* ---------- سئو ---------- */
  async listSeoPages() {
    return [...(await read()).seoPages].sort((a, b) => a.path.localeCompare(b.path));
  },
  async getSeoPage(path) {
    return (await read()).seoPages.find((p) => p.path === path) ?? null;
  },
  saveSeoPage: (input: SeoPageInput) =>
    mutate((db) => {
      const page: SeoPageSetting = { ...input, updatedAt: now() };
      const i = db.seoPages.findIndex((p) => p.path === input.path);
      if (i >= 0) db.seoPages[i] = page;
      else db.seoPages.push(page);
      return page;
    }),
  deleteSeoPage: (path) =>
    mutate((db) => {
      const before = db.seoPages.length;
      db.seoPages = db.seoPages.filter((p) => p.path !== path);
      return db.seoPages.length < before;
    }),

  async getSeoIntegrations() {
    return { ...DEFAULT_SEO_INTEGRATIONS, ...(await read()).seoIntegrations };
  },
  saveSeoIntegrations: (patch) =>
    mutate((db) => {
      db.seoIntegrations = { ...DEFAULT_SEO_INTEGRATIONS, ...db.seoIntegrations, ...patch, updatedAt: now() };
      return db.seoIntegrations;
    }),
};
