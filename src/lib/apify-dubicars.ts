import type { DubicarsListing } from "./dubicars";

const ACTOR_ID = "husseinelabeedy~dubicars-scraper";
const API_ROOT = "https://api.apify.com/v2";
type JsonRecord = Record<string, unknown>;

export class ApifyDubicarsError extends Error {}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}
function value(source: JsonRecord, names: string[]): unknown {
  for (const name of names) {
    const found = source[name];
    if (found !== undefined && found !== null && found !== "") return found;
  }
  return undefined;
}
function text(source: JsonRecord, names: string[]): string {
  const found = value(source, names);
  return found === undefined ? "" : String(found).trim();
}
function number(source: JsonRecord, names: string[]): number {
  const found = value(source, names);
  if (typeof found === "number") return Number.isFinite(found) ? found : 0;
  const parsed = Number(String(found ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}
function bool(source: JsonRecord, names: string[], fallback: boolean): boolean {
  const found = value(source, names);
  if (typeof found === "boolean") return found;
  if (typeof found === "string") return !/^(false|no|sold|unavailable)$/i.test(found.trim());
  return fallback;
}
function images(source: JsonRecord): string[] {
  const found = value(source, ["images", "imageUrls", "Image Links", "photos", "image", "Main Image"]);
  let list = Array.isArray(found) ? found : typeof found === "string" ? [found] : [];
  if (typeof found === "string" && found.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(found);
      if (Array.isArray(parsed)) list = parsed;
    } catch { /* invalid image JSON falls back to the raw string */ }
  }
  return list.filter((item): item is string => typeof item === "string" && /^https?:\/\//i.test(item)).slice(0, 12);
}
function fuel(raw: string): DubicarsListing["fuel"] {
  if (/diesel/i.test(raw)) return "diesel";
  if (/electric|battery|ev/i.test(raw)) return "electric";
  if (/hybrid/i.test(raw)) return "hybrid";
  return "petrol";
}
function transmission(raw: string): DubicarsListing["transmission"] {
  return /manual|\bmt\b/i.test(raw) ? "manual" : "automatic";
}
function mapItem(item: unknown, index: number): DubicarsListing | null {
  const source = record(item);
  const title = text(source, ["title", "Title", "name", "vehicleName", "carTitle"]);
  const make = text(source, ["brand", "make", "Make", "carMake"]);
  const rawModel = text(source, ["model", "Model", "carModel"]);
  const parts = title.split(/\s+/).filter(Boolean);
  const brand = make || parts[0] || "";
  const model = rawModel || parts.slice(1, 3).join(" ") || "";
  const modelYear = number(source, ["modelYear", "year", "Year", "carYear"]);
  const priceAed = number(source, ["priceAed", "price", "Price", "localPrice", "aedPrice"]);
  const url = text(source, ["url", "link", "Link", "listingUrl", "detailUrl"]);
  const externalId = text(source, ["externalId", "id", "listingId", "vehicleId"]) || url.match(/-(\d+)\.html/i)?.[1] || `apify-${index}-${brand}-${model}-${modelYear}`.replace(/[^\w-]/g, "-");
  if (!brand || !model || !modelYear || priceAed <= 0) return null;
  const specs = record(value(source, ["specifications", "specs", "details"]));
  const specText = `${text(source, ["fuel", "Fuel Type", "fuelType"])} ${text(source, ["transmission", "Transmission Type", "gearbox"])} ${text(specs, ["fuel", "fuelType", "transmission", "gearbox"])}`;
  return {
    externalId, url, title: title || `${brand} ${model}`, brand, model,
    trim: text(source, ["trim", "variant", "grade"]), modelYear, priceAed,
    exportPriceAed: number(source, ["exportPriceAed", "exportPrice"]),
    mileage: number(source, ["mileage", "KMs", "kilometers", "km"]),
    engineCc: number(source, ["engineCc", "engineCapacity", "engineSize"]),
    fuel: fuel(specText), transmission: transmission(specText),
    city: text(source, ["city", "location", "Location", "emirate"]),
    gcc: bool(source, ["gcc", "gccSpec", "regionalSpecs", "Regional Specs"], /gcc/i.test(text(specs, ["regionalSpecs", "spec"]))),
    bodyType: text(source, ["bodyType", "Body", "body"]), color: text(source, ["color", "Colour", "exteriorColor"]),
    doors: number(source, ["doors", "Doors", "doorCount"]), seats: number(source, ["seats", "seatCount"]),
    seller: text(source, ["seller", "sellerName", "Dealer", "dealer"]), images: images(source),
    available: bool(source, ["available", "isAvailable", "status"], true),
  };
}
export interface ApifyRunOptions {
  /** تعداد آگهی درخواستی از ابتدای فهرست؛ روی ورودی Actor و مقدار env اولویت دارد */
  maxCount?: number;
  /** تعداد آگهی ابتدای فهرست که کنار گذاشته می‌شود (Actor خودش offset ندارد) */
  skip?: number;
  /** توکن ذخیره‌شده در پنل؛ بر APIFY_API_TOKEN اولویت دارد */
  apiToken?: string;
}

function actorInput(options: ApifyRunOptions = {}): JsonRecord {
  const raw = process.env.APIFY_DUBICARS_INPUT?.trim();
  let base: JsonRecord = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) base = parsed as JsonRecord;
      else throw new ApifyDubicarsError("APIFY_DUBICARS_INPUT باید یک JSON object باشد.");
    } catch (e) {
      if (e instanceof ApifyDubicarsError) throw e;
      throw new ApifyDubicarsError("APIFY_DUBICARS_INPUT باید یک JSON object معتبر باشد.");
    }
  }
  return options.maxCount ? { ...base, maxCount: options.maxCount } : base;
}

/**
 * اجرای Actor و تبدیل dataset آن به مدل مشترک وارد‌سازی پروژه.
 * `billed` تعداد آیتم‌هایی است که Actor تولید کرده (و هزینه‌اش حساب شده) و
 * `received` فقط همان بازه‌ی درخواستی بعد از `skip` است.
 */
export async function fetchApifyDubicars(
  options: ApifyRunOptions = {},
): Promise<{ listings: DubicarsListing[]; received: number; billed: number }> {
  const token = options.apiToken?.trim() || process.env.APIFY_API_TOKEN?.trim();
  if (!token) {
    throw new ApifyDubicarsError(
      "توکن Apify تنظیم نشده است؛ آن را در پنل همگام‌سازی وارد کنید یا APIFY_API_TOKEN را در env بگذارید.",
    );
  }
  const response = await fetch(`${API_ROOT}/acts/${ACTOR_ID}/run-sync-get-dataset-items`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(actorInput(options)), cache: "no-store", signal: AbortSignal.timeout(290_000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new ApifyDubicarsError(`اجرای Apify ناموفق بود (HTTP ${response.status}): ${detail || "خطای نامشخص"}`);
  }
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new ApifyDubicarsError("پاسخ dataset از Apify آرایه نبود.");
  const skip = Math.max(0, Math.floor(options.skip ?? 0));
  const slice = skip > 0 ? data.slice(skip) : data;
  const unique = new Map<string, DubicarsListing>();
  slice.forEach((item, index) => {
    const listing = mapItem(item, skip + index);
    if (listing) unique.set(listing.externalId, listing);
  });
  return { listings: [...unique.values()], received: slice.length, billed: data.length };
}
