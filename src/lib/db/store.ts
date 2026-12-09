import type {
  AnalyticsAggregate, AnalyticsEvent, AnalyticsRealtime, ConsultationInput, ConsultationRequest,
  ExchangeRate, ImportFee, ImportFeeInput, ImportSettings, RequestStatus, SeoIntegrations, SeoPageInput,
  SeoPageSetting, SiteSettings, TrackedVehicle, TrackedVehicleInput, TrackedVehicleQuery,
  TransportRequest, TransportRequestInput, Vehicle, VehicleInput, VehicleQuery,
} from "../types";

export interface Stats {
  vehicles: number;
  published: number;
  requests: number;
  pendingRequests: number;
}

export interface Store {
  /** بررسی سلامت اتصال دیتابیس (برای health check) */
  ping?(): Promise<boolean>;
  listVehicles(q?: VehicleQuery): Promise<{ items: Vehicle[]; total: number }>;
  getVehicle(id: string): Promise<Vehicle | null>;
  /** همان getVehicle، ولی فقط اگر خودرو منتشرشده و قیمتش سالم باشد (برای مسیرهای عمومی) */
  getPublicVehicle(id: string): Promise<Vehicle | null>;
  createVehicle(input: VehicleInput): Promise<Vehicle>;
  updateVehicle(id: string, patch: Partial<VehicleInput>): Promise<Vehicle | null>;
  deleteVehicle(id: string): Promise<boolean>;
  listBrands(publishedOnly: boolean): Promise<string[]>;
  /** دریافت خودروها با شناسه‌ی خارجی دسته‌ای (تطبیق سریع در همگام‌سازی) */
  listByExternalIds(ids: string[]): Promise<Vehicle[]>;

  getRate(): Promise<ExchangeRate>;
  setRate(rate: number, source: string, isManual: boolean): Promise<ExchangeRate>;

  listFees(): Promise<ImportFee[]>;
  createFee(input: ImportFeeInput): Promise<ImportFee>;
  updateFee(id: string, patch: Partial<ImportFeeInput>): Promise<ImportFee | null>;
  deleteFee(id: string): Promise<boolean>;

  listRequests(): Promise<ConsultationRequest[]>;
  createRequest(input: ConsultationInput): Promise<ConsultationRequest>;
  updateRequestStatus(id: string, status: RequestStatus): Promise<ConsultationRequest | null>;
  deleteRequest(id: string): Promise<boolean>;

  listTransportRequests(): Promise<TransportRequest[]>;
  createTransportRequest(input: TransportRequestInput): Promise<TransportRequest>;
  updateTransportRequestStatus(id: string, status: RequestStatus): Promise<TransportRequest | null>;
  deleteTransportRequest(id: string): Promise<boolean>;

  getSettings(): Promise<SiteSettings>;
  saveSettings(patch: Partial<Omit<SiteSettings, "updatedAt">>): Promise<SiteSettings>;

  getImportSettings(): Promise<ImportSettings>;
  saveImportSettings(patch: Partial<ImportSettings>): Promise<ImportSettings>;

  listTrackedVehicles(q?: TrackedVehicleQuery): Promise<{ items: TrackedVehicle[]; total: number }>;
  getTrackedVehicle(id: string): Promise<TrackedVehicle | null>;
  createTrackedVehicle(input: TrackedVehicleInput): Promise<TrackedVehicle>;
  updateTrackedVehicle(id: string, patch: Partial<TrackedVehicleInput>): Promise<TrackedVehicle | null>;
  deleteTrackedVehicle(id: string): Promise<boolean>;
  /** پیدا کردن خودرو بر اساس ۶ رقم آخر شاسی (برای استعلام عمومی و بررسی تکرار) */
  findTrackedBySuffix(suffix: string): Promise<TrackedVehicle[]>;
  /** شماره‌ی ردیف بعدی برای ثبت خودکار */
  nextTrackedRow(): Promise<number>;

  stats(): Promise<Stats>;

  /* ---------- آمار بازدید ---------- */
  /** ثبت یک بازدید؛ اگر شناسه‌ی رویداد تکراری باشد false برمی‌گرداند */
  recordAnalyticsEvent(event: AnalyticsEvent): Promise<boolean>;
  /** آمار یک بازه به‌همراه بازه‌ی قبلی برای مقایسه (بازدید ربات‌ها و مدیران جدا می‌شود) */
  analyticsAggregate(range: { from: string; to: string; previousFrom: string; previousTo: string }): Promise<AnalyticsAggregate>;
  analyticsRealtime(): Promise<AnalyticsRealtime>;

  /* ---------- سئو ---------- */
  listSeoPages(): Promise<SeoPageSetting[]>;
  getSeoPage(path: string): Promise<SeoPageSetting | null>;
  saveSeoPage(input: SeoPageInput): Promise<SeoPageSetting>;
  deleteSeoPage(path: string): Promise<boolean>;

  getSeoIntegrations(): Promise<SeoIntegrations>;
  saveSeoIntegrations(patch: Partial<Omit<SeoIntegrations, "updatedAt">>): Promise<SeoIntegrations>;
}

export function vehicleTitle(v: Pick<Vehicle, "brand" | "model" | "modelYear">): string {
  return `${v.brand} ${v.model} ${v.modelYear}`;
}

/**
 * خودروی با قیمت ۱ درهم (یا کمتر) داده‌ی خرابِ منبع است؛ چنین خودرویی هیچ‌جا
 * در سایت نمایش داده نمی‌شود، ولی برای مدیر همچنان قابل مشاهده و اصلاح است.
 */
export function hasBrokenPrice(aedPrice: number): boolean {
  return !Number.isFinite(aedPrice) || aedPrice <= 1;
}

/** فیلتر و مرتب‌سازی مشترک (برای ذخیره‌ساز JSON) */
export function applyVehicleQuery(all: Vehicle[], q: VehicleQuery = {}): { items: Vehicle[]; total: number } {
  const s = q.search?.trim().toLowerCase();
  let list = all.filter((v) => {
    if (q.publishedOnly && !v.isPublished) return false;
    if (q.publishedOnly && hasBrokenPrice(v.aedPrice)) return false;
    if (q.brand && v.brand !== q.brand) return false;
    if (q.fuelType && v.fuelType !== q.fuelType) return false;
    if (q.transmission && v.transmission !== q.transmission) return false;
    if (q.status && v.status !== q.status) return false;
    if (q.yearMin && v.modelYear < q.yearMin) return false;
    if (q.yearMax && v.modelYear > q.yearMax) return false;
    if (q.yearOnly && v.modelYear < 2022) return false;
    if (q.priceMin && v.aedPrice < q.priceMin) return false;
    if (q.priceMax && v.aedPrice > q.priceMax) return false;
    if (s && !`${v.brand} ${v.model} ${v.description}`.toLowerCase().includes(s)) return false;
    return true;
  });
  const sorters: Record<string, (a: Vehicle, b: Vehicle) => number> = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    price_asc: (a, b) => a.aedPrice - b.aedPrice,
    price_desc: (a, b) => b.aedPrice - a.aedPrice,
    year_desc: (a, b) => b.modelYear - a.modelYear,
    mileage_asc: (a, b) => a.mileage - b.mileage,
  };
  list = [...list].sort(sorters[q.sort ?? "newest"] ?? sorters.newest);
  const total = list.length;
  const offset = q.offset ?? 0;
  const limit = q.limit ?? 100;
  return { items: list.slice(offset, offset + limit), total };
}

/** فیلتر، جستجو و مرتب‌سازی مشترک خودروهای قابل استعلام (برای ذخیره‌ساز JSON) */
export function applyTrackedQuery(all: TrackedVehicle[], q: TrackedVehicleQuery = {}): { items: TrackedVehicle[]; total: number } {
  const term = q.search?.trim().toLowerCase();
  const chassis = q.chassis?.trim();
  let list = all.filter((v) => {
    if (q.status && v.status !== q.status) return false;
    if (chassis && !v.chassisSuffix.includes(chassis)) return false;
    if (term && !`${v.carName} ${v.ownerName}`.toLowerCase().includes(term)) return false;
    return true;
  });
  const sorters: Record<string, (a: TrackedVehicle, b: TrackedVehicle) => number> = {
    row_asc: (a, b) => a.rowNumber - b.rowNumber || b.createdAt.localeCompare(a.createdAt),
    row_desc: (a, b) => b.rowNumber - a.rowNumber || b.createdAt.localeCompare(a.createdAt),
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  };
  list = [...list].sort(sorters[q.sort ?? "row_asc"] ?? sorters.row_asc);
  const total = list.length;
  const offset = Math.max(q.offset ?? 0, 0);
  const limit = Math.min(Math.max(q.limit ?? 20, 1), 5000);
  return { items: list.slice(offset, offset + limit), total };
}

export const DEFAULT_SETTINGS: Omit<SiteSettings, "updatedAt"> = {
  siteTitle: "گاراژ",
  siteDescription: "گاراژ؛ واردات خودرو از امارات با قیمت شفاف، حمل مطمئن و پیگیری تا تحویل به سراسر ایران ویژه کلیه مناطق آزاد.",
  whatsappNumber: "",
  whatsappMessage: "سلام، برای مشاوره‌ی خرید خودرو از امارات پیام می‌دهم.",
  contactEmail: "",
  contactPhone: "",
  address: "چابهار، استان سیستان و بلوچستان",
};

export const DEFAULT_SEO_INTEGRATIONS: Omit<SeoIntegrations, "updatedAt"> = {
  gscSiteUrl: "",
  ga4PropertyId: "",
  ga4MeasurementId: "",
  pageSpeedUrl: "",
};

export const DEFAULT_IMPORT_SETTINGS: ImportSettings = {
  enabled: false,
  lastSyncAt: null,
  lastError: null,
  cursorPage: 1,
  totalPages: 0,
  totalResults: 0,
  cursorFails: 0,
  totalImported: 0,
  totalUpdated: 0,
  apifyMaxCount: 30,
  apifyFrom: 1,
  apifyCoveredTo: 0,
  apifyFullTotal: 0,
  apifyCycleDone: false,
  apifyApiToken: "",
};
