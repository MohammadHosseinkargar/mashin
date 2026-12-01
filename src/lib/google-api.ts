import "server-only";
import crypto from "node:crypto";

/**
 * اتصال امن به سرویس‌های گوگل از سمت سرور.
 * کلیدها فقط از متغیرهای محیطی خوانده می‌شوند و هرگز به مرورگر فرستاده نمی‌شوند:
 *  - GOOGLE_SERVICE_ACCOUNT_JSON : کلید JSON حساب سرویس (برای Search Console و GA4 Data API)
 *  - PAGESPEED_API_KEY           : کلید API برای PageSpeed Insights
 * بدون این کلیدها، وضعیت «متصل نشده» و مراحل لازم نمایش داده می‌شود و هیچ داده‌ی ساختگی ساخته نمی‌شود.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const parsed = JSON.parse(text) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export function googleCredentialsAvailable(): boolean {
  return serviceAccount() !== null;
}

export function pageSpeedKeyAvailable(): boolean {
  return Boolean(process.env.PAGESPEED_API_KEY?.trim());
}

const tokenCache = globalThis as unknown as { __googleTokens?: Record<string, { token: string; expiresAt: number }> };

async function accessToken(scopes: string[]): Promise<string> {
  const account = serviceAccount();
  if (!account) throw new Error("کلید حساب سرویس گوگل تنظیم نشده است.");
  const cacheKey = scopes.join(" ");
  const cached = tokenCache.__googleTokens?.[cacheKey];
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({ iss: account.client_email, scope: cacheKey, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
  ).toString("base64url");
  const signature = crypto.createSign("RSA-SHA256").update(`${header}.${claim}`).sign(account.private_key, "base64url");
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`دریافت توکن گوگل ناموفق بود (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("پاسخ گوگل توکنی نداشت.");
  tokenCache.__googleTokens = {
    ...(tokenCache.__googleTokens ?? {}),
    [cacheKey]: { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 },
  };
  return data.access_token;
}

function isoDay(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

/* ---------- Google Search Console ---------- */

export interface GscQueryRow {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscPageRow {
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscSeriesRow {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscData {
  siteUrl: string;
  days: number;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  series: GscSeriesRow[];
  queries: GscQueryRow[];
  pages: GscPageRow[];
}

interface GscApiRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

async function gscQuery(siteUrl: string, body: Record<string, unknown>): Promise<GscApiRow[]> {
  const token = await accessToken([GSC_SCOPE]);
  const res = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      res.status === 403
        ? "دسترسی این حساب سرویس به Search Console این سایت داده نشده است. در Search Console → Settings → Users and permissions حساب سرویس را با نقش Full اضافه کنید."
        : `خطای Search Console (${res.status}): ${text.slice(0, 200)}`,
    );
  }
  const data = (await res.json()) as { rows?: GscApiRow[] };
  return data.rows ?? [];
}

export async function fetchSearchConsole(siteUrl: string, days = 28): Promise<GscData> {
  const startDate = isoDay(-(Math.max(7, Math.min(days, 90)) - 1));
  const endDate = isoDay(-1); // داده‌های کامل تا دیروز در دسترس است
  const range = { startDate, endDate };

  const [totalsRows, byDate, byQuery, byPage] = await Promise.all([
    gscQuery(siteUrl, { ...range, dimensions: [] }),
    gscQuery(siteUrl, { ...range, dimensions: ["date"], rowLimit: 100 }),
    gscQuery(siteUrl, { ...range, dimensions: ["query"], rowLimit: 25 }),
    gscQuery(siteUrl, { ...range, dimensions: ["page"], rowLimit: 15 }),
  ]);

  const pick = (row?: GscApiRow) => ({
    clicks: Math.round(row?.clicks ?? 0),
    impressions: Math.round(row?.impressions ?? 0),
    ctr: row?.ctr ?? 0,
    position: row?.position ?? 0,
  });

  return {
    siteUrl,
    days: Math.max(7, Math.min(days, 90)),
    totals: pick(totalsRows[0]),
    series: byDate.map((row) => ({ date: row.keys?.[0] ?? "", ...pick(row) })),
    queries: byQuery.map((row) => ({ query: row.keys?.[0] ?? "", ...pick(row) })),
    pages: byPage.map((row) => ({ page: row.keys?.[0] ?? "", ...pick(row) })),
  };
}

export interface IndexStatusSample {
  urls: number;
  indexed: number;
  notIndexed: number;
  results: { url: string; verdict: string; coverageState: string }[];
}

/** وضعیت ایندکس نمونه‌ای از صفحه‌ها با URL Inspection API (محدود به نمونه، نه کل سایت) */
export async function fetchIndexStatus(siteUrl: string, urls: string[]): Promise<IndexStatusSample> {
  const token = await accessToken([GSC_SCOPE]);
  const sample = urls.slice(0, 8);
  const results: IndexStatusSample["results"] = [];

  for (const url of sample) {
    try {
      const res = await fetch("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ inspectionUrl: url, siteUrl }),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string } };
      };
      const status = data.inspectionResult?.indexStatusResult;
      if (!status) continue;
      results.push({ url, verdict: status.verdict ?? "UNKNOWN", coverageState: status.coverageState ?? "" });
    } catch {
      // یک URL خطادار کل بررسی را متوقف نمی‌کند
    }
  }

  const indexed = results.filter((r) => r.verdict === "PASS").length;
  return { urls: results.length, indexed, notIndexed: results.length - indexed, results };
}

/* ---------- GA4 ---------- */

export interface Ga4Realtime {
  activeUsers5: number;
  activeUsers30: number;
  pageViews5: number;
}

export async function fetchGa4Realtime(propertyId: string): Promise<Ga4Realtime> {
  const token = await accessToken([GA4_SCOPE]);

  const report = async (metrics: string[], startMinutesAgo: number) => {
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runRealtimeReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ metrics: metrics.map((name) => ({ name })), minuteRanges: [{ startMinutesAgo, endMinutesAgo: 0 }] }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(
        res.status === 403
          ? "این حساب سرویس به GA4 Data API دسترسی ندارد؛ آن را در Google Analytics → Admin → Property access management اضافه کنید."
          : `خطای GA4 (${res.status}): ${text.slice(0, 200)}`,
      );
    }
    const data = (await res.json()) as { rows?: { metricValues?: { value?: string }[] }[] };
    return Number(data.rows?.[0]?.metricValues?.[0]?.value ?? 0);
  };

  const [activeUsers5, activeUsers30, pageViews5] = await Promise.all([
    report(["activeUsers"], 5),
    report(["activeUsers"], 30),
    report(["screenPageViews"], 5),
  ]);
  return { activeUsers5, activeUsers30, pageViews5 };
}

/* ---------- PageSpeed Insights ---------- */

export interface PageSpeedResult {
  url: string;
  strategy: "mobile" | "desktop";
  performanceScore: number | null;
  lcpMs: number | null;
  cls: number | null;
  inpMs: number | null;
  ttfbMs: number | null;
}

export async function fetchPageSpeed(url: string, strategy: "mobile" | "desktop" = "mobile"): Promise<PageSpeedResult> {
  const key = process.env.PAGESPEED_API_KEY?.trim();
  if (!key) throw new Error("کلید PageSpeed Insights تنظیم نشده است.");
  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", url);
  endpoint.searchParams.set("key", key);
  endpoint.searchParams.set("strategy", strategy);
  endpoint.searchParams.append("category", "performance");

  const res = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PageSpeed Insights خطا داد (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    lighthouseResult?: {
      categories?: { performance?: { score?: number } };
      audits?: Record<string, { numericValue?: number }>;
    };
  };
  const audits = data.lighthouseResult?.audits ?? {};
  const num = (id: string) => (typeof audits[id]?.numericValue === "number" ? (audits[id].numericValue as number) : null);
  const score = data.lighthouseResult?.categories?.performance?.score;
  return {
    url,
    strategy,
    performanceScore: typeof score === "number" ? Math.round(score * 100) : null,
    lcpMs: num("largest-contentful-paint"),
    cls: num("cumulative-layout-shift"),
    inpMs: num("interaction-to-next-paint") ?? num("experimental-interaction-to-next-paint"),
    ttfbMs: num("server-response-time"),
  };
}
