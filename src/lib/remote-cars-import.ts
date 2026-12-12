import "server-only";

import { BLOCKED_LISTING_SOURCES, REMOTE_CARS_SOURCE } from "@/lib/car-source-policy";
import { db } from "@/lib/db";
import { fetchAllRemoteCars } from "@/lib/remote-cars";
import { revalidatePublicPages } from "@/lib/revalidate";
import type { Vehicle, VehicleInput } from "@/lib/types";

const SOURCE = REMOTE_CARS_SOURCE;
/** سقف هر صفحه در دیتابیس پستگرس ۵۰۰ است؛ برای دیدن همه‌ی رکوردها صفحه‌به‌صفحه می‌خوانیم. */
const LIST_PAGE = 500;

/** سقف ستون‌های دیتابیس: brand = VARCHAR(100) و model = VARCHAR(200). */
const BRAND_MAX = 100;
const MODEL_MAX = 200;
const CHUNK = 4;

type RemoteCar = Record<string, unknown>;

function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined) return 0;
  const n = Number(String(v).replace(/[,٬\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

/**
 * متن تک‌خطی و محدودشده به سقف ستون؛ علت خطای
 * «value too long for type character varying(200)» همین سرریز model بود.
 */
function clampText(v: unknown, max: number): string {
  const s = str(v).replace(/\s+/g, " ");
  return s.length > max ? s.slice(0, max).trimEnd() : s;
}

/**
 * فید راه دور امکانات را به‌صورت متن می‌فرستد اما بعضی آگهی‌ها با «[object Object]»
 * و شناسه‌های خالی عددی می‌آیند؛ همان چیزی که در صفحه‌ی خودرو به‌صورت «امکانات
 * [object Object] ۵۰ ۷۰ ...» دیده می‌شد. فقط نام‌های خوانا نگه داشته می‌شوند.
 */
function cleanFeatures(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const raw of value) {
    const text = str(raw).replace(/\s+/g, " ").trim();
    if (!text || text === "[object Object]" || /^\d+$/.test(text)) continue;
    const item = text.length > 120 ? text.slice(0, 120).trimEnd() : text;
    if (!out.includes(item)) out.push(item);
    if (out.length >= 40) break;
  }
  return out;
}

/** اولین عدد داخل مقدار متنی؛ «4 Doors» → 4 و «2500 cc» → 2500 */
function firstNumber(v: unknown): number {
  const m = /\d+(?:\.\d+)?/.exec(str(v).replace(/[,٬]/g, ""));
  return m ? Number(m[0]) : 0;
}

function carId(c: RemoteCar): string {
  if (c.id !== undefined && c.id !== null) return String(c.id);
  if (c.url) return String(c.url);
  if (c.link) return String(c.link);
  if (c.sourceUrl) return String(c.sourceUrl);
  return JSON.stringify(c).slice(0, 80);
}

function mapFuel(v: unknown): "petrol" | "diesel" | "electric" | "hybrid" {
  const s = str(v).toLowerCase();
  if (s.includes("electric") || s.includes("battery") || s.includes("برق")) return "electric";
  if (s.includes("diesel") || s.includes("دیزل")) return "diesel";
  if (s.includes("hybrid") || s.includes("هیبرید")) return "hybrid";
  return "petrol";
}

function mapTransmission(v: unknown): "manual" | "automatic" {
  const s = str(v).toLowerCase();
  if (s.includes("manual") || s === "mt") return "manual";
  return "automatic";
}

function engineCc(c: RemoteCar): number {
  for (const key of ["engineCapacity", "engineCc", "engine_cc", "engineSizeCc", "engineSize"]) {
    const v = firstNumber(c[key]);
    if (v >= 500 && v <= 8000) return Math.round(v);
    if (v > 0 && v < 20) return Math.round(v * 1000);
  }
  const text = `${str(c.title)} ${str(c.trim)}`;
  const cc = /\b(\d{3,4})\s*cc\b/i.exec(text);
  if (cc) {
    const v = Number(cc[1]);
    if (v >= 500 && v <= 8000) return v;
  }
  const liters = /\b(\d(?:\.\d)?)\s*l\b/i.exec(text);
  if (liters) return Math.round(Number(liters[1]) * 1000);
  return 0;
}

function toVehicle(c: RemoteCar): VehicleInput {
  const brand = clampText(c.brand || c.make || c.manufacturer || c.car_make, BRAND_MAX) || "Unknown";
  const modelRaw = str(c.model || c.car_model);
  const trim = str(c.trim || c.trimName);
  // در این فید، model خودش عنوان کامل آگهی است؛ originalModel نام تمیز مدل است.
  let modelText = str(c.originalModel) || modelRaw || str(c.title) || "Unknown";
  if (trim && !modelText.toLowerCase().includes(trim.toLowerCase())) modelText = `${modelText} ${trim}`;
  const model = clampText(modelText, MODEL_MAX) || "Unknown";

  const yearRaw = num(c.year ?? c.yearNumber ?? c.modelYear ?? c.model_year ?? c.yearModel ?? c.car_year);
  const currentYear = new Date().getFullYear();
  const modelYear = yearRaw > 0 ? Math.min(currentYear + 2, Math.max(1950, Math.round(yearRaw))) : currentYear;
  const price = num(c.price ?? c.priceAed ?? c.price_aed ?? c.aedPrice ?? c.aed_price);
  const aedPrice = price > 0 ? price : 1;
  const mileage = Math.max(0, Math.round(num(c.mileage ?? c.km ?? c.mileageKm ?? c.mileage_km)));
  const fuelType = mapFuel(c.fuel ?? c.fuelType ?? c.fuel_type);
  const transmission = mapTransmission(c.transmission ?? c.gearBox ?? c.transmissionType ?? c.transmission_type);
  const imagesRaw = Array.isArray(c.images) ? c.images : (c.image ? [c.image] : []);
  const images = imagesRaw
    .map((x) => str(x))
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 12);
  const bodyType = str(c.bodyType ?? c.body_type ?? c.body);
  const color = str(c.color ?? c.exterior_color ?? c.exteriorColor);
  const location = str(c.location ?? c.place ?? c.city ?? c.address);
  const url = str(c.url ?? c.link ?? c.sourceUrl ?? c.source_url);
  const sold = Boolean(c.sold) || str(c.status).toLowerCase() === "sold";
  const status: VehicleInput["status"] = sold ? "unavailable" : "available";
  const seats = firstNumber(c.seats ?? c.noOfSeats ?? c.capacity ?? c.seat_count ?? c.seatCount);
  const doors = firstNumber(c.doors ?? c.door_count ?? c.doorCount);
  const gcc = c.gcc ?? c.gccSpec ?? c.gcc_spec ?? c.regionalSpec ?? c.regional_spec;
  const phone = str(c.phone ?? c.phoneNormalized ?? c.phone_normalized);
  const mapUrl = str(c.map_url ?? c.mapUrl ?? c.map_url);
  const cc = engineCc(c);

  const descriptionParts: string[] = [];
  if (str(c.description)) descriptionParts.push(str(c.description));
  else {
    descriptionParts.push(
      `${brand} ${model} مدل ${modelYear}${location ? ` از ${location} امارات` : ""}؛ کارکرد ${mileage.toLocaleString("en-US")} کیلومتر، ${fuelType === "electric" ? "برقی" : fuelType}، دندهٔ ${transmission === "automatic" ? "اتوماتیک" : "دستی"}${gcc ? "، اسپک GCC" : ""}${cc ? `، حجم موتور ${cc} سی‌سی` : ""}.`
    );
    if (bodyType) descriptionParts.push(`نوع بدنه: ${bodyType}.`);
    if (color) descriptionParts.push(`رنگ: ${color}.`);
    if (str(c.title)) descriptionParts.push(str(c.title));
    if (url) descriptionParts.push(`\nمنبع آگهی: ${url}`);
  }
  const description = descriptionParts.filter(Boolean).join("\n").slice(0, 5000);

  const specifications: Record<string, string | number | boolean> = {
    source: SOURCE,
    externalId: carId(c),
    sourceUrl: url,
    location,
    gccSpec: Boolean(gcc && (typeof gcc === "boolean" ? gcc : /gcc/i.test(str(gcc)))),
    currency: str(c.currency) || "AED",
    originalTitle: str(c.title),
    bodyType,
    color,
    doors,
    seats,
  };
  if (phone) specifications.phone = phone;
  if (mapUrl) specifications.mapUrl = mapUrl;
  if (c.updatedAt) specifications.updatedAt = str(c.updatedAt);

  const features = cleanFeatures(c.features);

  return {
    brand,
    model,
    modelYear,
    aedPrice,
    images,
    specifications,
    mileage,
    engineCapacity: cc,
    fuelType,
    transmission,
    features,
    description,
    status,
    isPublished: true,
  };
}

/** JSON با کلیدهای مرتب‌شده؛ مقایسه‌ی پایدار مستقل از بازچینش کلیدها در JSONB */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.keys(v as Record<string, unknown>)
          .sort()
          .reduce<Record<string, unknown>>((acc, k) => {
            acc[k] = (v as Record<string, unknown>)[k];
            return acc;
          }, {})
      : v
  );
}

type Comparable = {
  brand: string;
  model: string;
  modelYear: number;
  aedPrice: number;
  mileage: number;
  engineCapacity: number;
  fuelType: string;
  transmission: string;
  status: string;
  description: string;
  images: string[];
  features: string[];
  specifications: Record<string, unknown>;
};

function needsUpdate(v: Comparable, next: VehicleInput): boolean {
  return (
    v.brand !== next.brand ||
    v.model !== next.model ||
    v.modelYear !== next.modelYear ||
    v.aedPrice !== next.aedPrice ||
    v.mileage !== next.mileage ||
    v.engineCapacity !== next.engineCapacity ||
    v.fuelType !== next.fuelType ||
    v.transmission !== next.transmission ||
    v.status !== next.status ||
    v.description !== next.description ||
    stableJson(v.images) !== stableJson(next.images) ||
    stableJson(v.features) !== stableJson(next.features) ||
    stableJson(v.specifications) !== stableJson(next.specifications)
  );
}

export interface RemoteImportResult {
  created: number;
  updated: number;
  unchanged: number;
  /** آگهی‌های تکراری داخل خود فید (فقط یک بار وارد می‌شوند) */
  duplicates: number;
  /** خودروهایی که از منبع دیگری در سایت هستند؛ دست‌نخورده می‌مانند */
  skippedForeign: number;
  /** خودروهای API که از فید حذف شده‌اند و «ناموجود» شدند */
  removed: number;
  /** خودروهای منابع دیگر (Dubicars/Apify) که از کاتالوگ پنهان شدند */
  hiddenForeign: number;
  failed: number;
  total: number;
  dryRun: boolean;
  notModified: boolean;
  errors: string[];
}

/** همه‌ی خودروهای دیتابیس، صفحه‌به‌صفحه (سقف هر صفحه ۵۰۰ است). */
async function listAllVehicles(): Promise<Vehicle[]> {
  const all: Vehicle[] = [];
  for (let offset = 0; offset < 200_000; offset += LIST_PAGE) {
    const { items } = await db.listVehicles({ limit: LIST_PAGE, offset });
    all.push(...items);
    if (items.length < LIST_PAGE) break;
  }
  return all;
}

/**
 * فید API تنها منبع حقیقت است:
 * - هر خودروی API که در فید نیست «ناموجود» می‌شود (در سایت با برچسب ناموجود می‌ماند).
 * - خودروهای Dubicars/Apify از کاتالوگ عمومی پنهان می‌شوند.
 * خودروهای دستیِ مدیر (بدون source) دست‌نخورده می‌مانند.
 */
async function reconcileSources(liveIds: Set<string>): Promise<{ removed: number; hiddenForeign: number }> {
  const all = await listAllVehicles();
  let removed = 0;
  let hiddenForeign = 0;
  await Promise.all(
    all.map(async (v) => {
      const source = String(v.specifications.source ?? "");
      if (source === SOURCE) {
        if (liveIds.has(String(v.specifications.externalId ?? ""))) return;
        if (v.status === "unavailable") return;
        removed++;
        await db.updateVehicle(v.id, { status: "unavailable" });
        return;
      }
      if (BLOCKED_LISTING_SOURCES.includes(source)) {
        if (!v.isPublished && v.status === "unavailable") return;
        hiddenForeign++;
        await db.updateVehicle(v.id, { status: "unavailable", isPublished: false });
      }
    })
  );
  return { removed, hiddenForeign };
}

/** ETag آخرین فید خوانده‌شده؛ اگر فید تغییر نکرده باشد کل دانلود رد می‌شود. */
let lastEtag: string | null = null;
/** جلوگیری از اجرای هم‌زمان دو همگام‌سازی (پس‌زمینه + دکمه‌ی پنل) که رکورد تکراری می‌سازد. */
let running = false;

/**
 * زمان آخرین تلاش/موفقیت همگام‌سازی در globalThis نگه داشته می‌شود، چون Next
 * گرافِ ماژولِ instrumentation و route/page ها را جدا می‌سازد.
 */
const g = globalThis as unknown as {
  __remoteCarsSync?: { lastAttemptAt: number; lastSuccessAt: number };
};

function syncState(): { lastAttemptAt: number; lastSuccessAt: number } {
  g.__remoteCarsSync ??= { lastAttemptAt: 0, lastSuccessAt: 0 };
  return g.__remoteCarsSync;
}

/** کمترین فاصله‌ی دو تلاش پیاپی، تا هر بازدید صفحه یک همگام‌سازی تازه راه نیندازد. */
const MIN_ATTEMPT_GAP_MS = 60_000;

/**
 * تازه‌سازی تنبل: هر درخواستی (صفحه‌ی سایت یا API) می‌تواند این را صدا بزند؛
 * اگر از آخرین همگام‌سازی موفق بیش از maxAgeMs گذشته باشد یک همگام‌سازی اجرا می‌شود.
 * با این کار حتی اگر کار پس‌زمینه اجرا نشود، لیست سایت خودش تازه می‌ماند.
 * خروجی true یعنی همین تماس همگام‌سازی را اجرا کرد.
 */
export async function ensureRemoteCarsFresh(maxAgeMs?: number): Promise<boolean> {
  if (process.env.REMOTE_CARS_AUTO_SYNC?.trim().toLowerCase() === "false") return false;
  const state = syncState();
  const now = Date.now();
  if (maxAgeMs === undefined) {
    const minutes = Number(process.env.REMOTE_CARS_MAX_AGE_MINUTES);
    maxAgeMs = (Number.isFinite(minutes) && minutes > 0 ? Math.min(1440, minutes) : 5) * 60_000;
  }
  if (running) return false;
  if (state.lastSuccessAt && now - state.lastSuccessAt < maxAgeMs) return false;
  if (now - state.lastAttemptAt < MIN_ATTEMPT_GAP_MS) return false;
  state.lastAttemptAt = now;
  console.log("[remote-cars] فید کهنه بود؛ همگام‌سازی پس از ارسال پاسخ شروع شد.");
  const r = await syncRemoteCars();
  console.log(
    `[remote-cars] همگام‌سازی تنبل: ${r.created} جدید، ${r.updated} به‌روزرسانی، ${r.removed} ناموجود شد (کل ${r.total}).`
  );
  return true;
}

/**
 * واردسازی خودکار ماشین‌های API راه دور به استور «خودروها».
 * کلید یکتا برای هر آگهی، specifications.externalId است؛ پس اجرای تکراری
 * رکورد جدید نمی‌سازد. رکوردهایی که منبع دیگری (مثل Dubicars) ساخته‌اند
 * دست‌نخورده می‌مانند تا دو واردکننده روی هم نیفتند.
 */
export async function syncRemoteCars(options: { dryRun?: boolean; force?: boolean } = {}): Promise<RemoteImportResult> {
  const dryRun = Boolean(options.dryRun);
  if (running) throw new Error("همگام‌سازی ماشین‌های API همین حالا در حال اجراست؛ لطفاً کمی بعد دوباره تلاش کنید.");

  running = true;
  try {
    const fetched = await fetchAllRemoteCars({ etag: dryRun || options.force ? null : lastEtag });
    const empty: RemoteImportResult = {
      created: 0, updated: 0, unchanged: 0, duplicates: 0,
      skippedForeign: 0, removed: 0, hiddenForeign: 0, failed: 0, total: 0, dryRun,
      notModified: fetched.notModified, errors: [],
    };
    if (fetched.notModified) {
      syncState().lastSuccessAt = Date.now();
      return empty;
    }

    // حذف تکرار داخل فید: هر externalId فقط یک بار پردازش می‌شود.
    const seen = new Set<string>();
    const jobs: { id: string; car: RemoteCar }[] = [];
    for (const car of fetched.cars as RemoteCar[]) {
      const id = carId(car);
      if (seen.has(id)) continue;
      seen.add(id);
      jobs.push({ id, car });
    }

    const existing = jobs.length ? await db.listByExternalIds(jobs.map((j) => j.id)) : [];
    const byExternal = new Map(existing.map((v) => [String(v.specifications.externalId ?? ""), v]));

    const result: RemoteImportResult = {
      ...empty,
      total: jobs.length,
      duplicates: fetched.cars.length - jobs.length,
    };

    for (let i = 0; i < jobs.length; i += CHUNK) {
      await Promise.all(
        jobs.slice(i, i + CHUNK).map(async (job) => {
          try {
            const data = toVehicle(job.car);
            const found = byExternal.get(job.id) ?? null;
            if (found) {
              if (String(found.specifications.source ?? "") !== SOURCE) {
                result.skippedForeign++;
                return;
              }
              if (needsUpdate(found as never, data)) {
                result.updated++;
                if (!dryRun) await db.updateVehicle(found.id, data);
              } else {
                result.unchanged++;
              }
            } else {
              result.created++;
              if (!dryRun) await db.createVehicle(data);
            }
          } catch (e) {
            result.failed++;
            if (result.errors.length < 5) {
              result.errors.push(`${job.id}: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        })
      );
    }

    syncState().lastAttemptAt = Date.now();

    // فقط وقتی همه‌ی رکوردها سالم ذخیره شدند ETag را نگه می‌داریم تا خطاها در اجرای بعدی دوباره تلاش شوند.
    if (!dryRun && result.failed === 0) {
      // فید خالی یعنی خطای منبع؛ در این حالت هیچ خودرویی «ناموجود» نمی‌شود.
      if (seen.size > 0) {
        const reconciled = await reconcileSources(seen);
        result.removed = reconciled.removed;
        result.hiddenForeign = reconciled.hiddenForeign;
      }
      lastEtag = fetched.etag;
    }

    // data در پس‌زمینه هم عوض می‌شود؛ بدون این، HTML کش‌شده‌ی سایت تا ۳۰ ثانیه و
    // در عمل تا بازکردن پنل قدیمی می‌ماند.
    if (!dryRun && result.failed === 0 && (result.created || result.updated || result.removed || result.hiddenForeign)) {
      revalidatePublicPages();
    }
    if (!dryRun && result.failed === 0) syncState().lastSuccessAt = Date.now();

    return result;
  } finally {
    running = false;
  }
}
