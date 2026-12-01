import type { AnalyticsAggregate, AnalyticsBucket, AnalyticsCounts, AnalyticsDailyPoint, AnalyticsDevice, AnalyticsSource } from "./types";

/**
 * ابزارهای مشترک آمار بازدید (بدون وابستگی به محیط) که هم ذخیره‌سازها و هم API از آن استفاده می‌کنند.
 * همه‌ی محاسبات «روز» به وقت تهران انجام می‌شود تا آمار با تقویم ایران هم‌خوان باشد.
 */

export const TEHRAN_TZ = "Asia/Tehran";
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TEHRAN_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** روز جاری به وقت تهران با قالب YYYY-MM-DD */
export function tehranDay(date: Date = new Date()): string {
  return dayFormatter.format(date);
}

export function addDays(day: string, amount: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
}

/** فهرست روزهای بین دو تاریخ (شامل هر دو سر) */
export function dayList(from: string, to: string): string[] {
  if (!from || !to || from > to) return [];
  const out: string[] = [];
  let current = from;
  let guard = 0;
  while (current <= to && guard++ < 400) {
    out.push(current);
    current = addDays(current, 1);
  }
  return out;
}

export function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export const RANGE_PRESETS = ["today", "yesterday", "7d", "30d", "month", "last_month", "custom"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_LABEL: Record<RangePreset, string> = {
  today: "امروز",
  yesterday: "دیروز",
  "7d": "۷ روز اخیر",
  "30d": "۳۰ روز اخیر",
  month: "این ماه",
  last_month: "ماه گذشته",
  custom: "بازه‌ی دلخواه",
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface ResolvedRange {
  preset: RangePreset;
  from: string;
  to: string;
  /** بازه‌ی قبلی با همان طول، برای مقایسه */
  previousFrom: string;
  previousTo: string;
  days: number;
}

/** بازه‌ی درخواستی مدیر را به دو تاریخ YYYY-MM-DD تبدیل می‌کند (حداکثر ۳۶۵ روز) */
export function resolveRange(presetRaw?: string | null, fromRaw?: string | null, toRaw?: string | null): ResolvedRange {
  const preset: RangePreset = (RANGE_PRESETS as readonly string[]).includes(presetRaw ?? "") ? (presetRaw as RangePreset) : "7d";
  const today = tehranDay();
  const pick = (day: string) => (ISO_DAY.test(day) ? day : today);

  let from = today;
  let to = today;

  switch (preset) {
    case "today":
      break;
    case "yesterday":
      from = to = addDays(today, -1);
      break;
    case "30d":
      from = addDays(today, -29);
      break;
    case "month": {
      from = `${today.slice(0, 7)}-01`;
      break;
    }
    case "last_month": {
      const firstThis = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
      const firstLast = new Date(firstThis);
      firstLast.setUTCMonth(firstLast.getUTCMonth() - 1);
      const lastLast = new Date(firstThis);
      lastLast.setUTCDate(0);
      from = firstLast.toISOString().slice(0, 10);
      to = lastLast.toISOString().slice(0, 10);
      break;
    }
    case "custom": {
      from = pick(fromRaw ?? "");
      to = pick(toRaw ?? "");
      if (from > to) [from, to] = [to, from];
      break;
    }
    case "7d":
    default:
      from = addDays(today, -6);
      break;
  }

  if (diffDays(from, to) > 365) from = addDays(to, -364);
  if (to > today) to = today;

  const days = Math.max(1, diffDays(from, to));
  return { preset, from, to, previousFrom: addDays(from, -days), previousTo: addDays(from, -1), days };
}

export function emptyCounts(): AnalyticsCounts {
  return { visitors: 0, pageViews: 0, sessions: 0, newUsers: 0, returningUsers: 0 };
}

/** روزهای بدون داده را صفر پر می‌کند تا نمودار بازه‌ها را کامل نشان دهد */
export function fillDaily(daily: AnalyticsDailyPoint[], from: string, to: string): AnalyticsDailyPoint[] {
  const map = new Map(daily.map((d) => [d.date, d]));
  return dayList(from, to).map((date) => map.get(date) ?? { date, ...emptyCounts() });
}

export function emptyAggregate(from: string, to: string): AnalyticsAggregate {
  return {
    from,
    to,
    totals: emptyCounts(),
    previous: emptyCounts(),
    daily: [],
    topPages: [],
    sources: [],
    devices: [],
    browsers: [],
    operatingSystems: [],
    excluded: { bots: 0, admins: 0 },
  };
}

export function percentChange(current: number, previous: number): number | null {
  if (!previous) return current > 0 ? 100 : null;
  return ((current - previous) / previous) * 100;
}

/** درصد سهم هر بخش از مجموع (۰ وقتی مجموع صفر است) */
export function withShares(rows: AnalyticsBucket[]): (AnalyticsBucket & { share: number })[] {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return rows.map((r) => ({ ...r, share: total > 0 ? (r.value / total) * 100 : 0 }));
}

/* ---------- تشخیص دستگاه، سیستم‌عامل و مرورگر ---------- */

const BOT_RE =
  /bot|crawler|spider|crawling|slurp|bingpreview|googlebot|bingbot|yandex|baiduspider|duckduckbot|sogou|exabot|facebot|ia_archiver|semrush|ahrefs|mj12|dotbot|petalbot|applebot|headlesschrome|lighthouse|pagespeed|gtmetrix|pingdom|uptime|curl|wget|python-requests|go-http-client|axios|node-fetch/i;

export function isBotUserAgent(ua: string): boolean {
  if (!ua) return true;
  return BOT_RE.test(ua);
}

export function parseUserAgent(ua: string, viewportWidth?: number): { device: AnalyticsDevice; os: string; browser: string } {
  const u = ua || "";

  let device: AnalyticsDevice = "desktop";
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(u)) device = "tablet";
  else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(u)) device = "mobile";
  else if (typeof viewportWidth === "number" && viewportWidth > 0) {
    device = viewportWidth < 640 ? "mobile" : viewportWidth < 1024 ? "tablet" : "desktop";
  }

  let os = "سایر";
  if (/Windows NT/i.test(u)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(u)) os = "iOS";
  else if (/Android/i.test(u)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(u)) os = "macOS";
  else if (/CrOS/i.test(u)) os = "ChromeOS";
  else if (/Linux/i.test(u)) os = "Linux";

  let browser = "سایر";
  if (/Edg\//i.test(u)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(u)) browser = "Opera";
  else if (/SamsungBrowser/i.test(u)) browser = "Samsung Internet";
  else if (/YaBrowser/i.test(u)) browser = "Yandex";
  else if (/Firefox\/|FxiOS/i.test(u)) browser = "Firefox";
  else if (/CriOS|Chrome\//i.test(u)) browser = "Chrome";
  else if (/Safari\//i.test(u)) browser = "Safari";

  return { device, os, browser };
}

/* ---------- دسته‌بندی منبع ورود ---------- */

const SEARCH_HOSTS = /(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.[a-z.]+|duckduckgo\.com|yandex\.[a-z.]+|ecosia\.org|brave\.com|search\.brave\.com|ask\.com|baidu\.com|qwant\.com)$/i;
const SOCIAL_HOSTS =
  /(^|\.)(instagram\.com|facebook\.com|fb\.com|t\.co|x\.com|twitter\.com|t\.me|telegram\.org|telegram\.me|whatsapp\.com|wa\.me|linkedin\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|threads\.net|reddit\.com|aparat\.com|viber\.com|snapchat\.com|tiktok\.com|virgool\.io)$/i;

export function hostOf(url: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/** منبع ورود بر پایه‌ی ارجاع‌دهنده و پارامترهای کمپین (همگی سمت سرور و بدون ذخیره‌ی کد رهگیری) */
export function classifySource(referrer: string, search: string, ownHost: string): { source: AnalyticsSource; referrerHost: string } {
  const host = hostOf(referrer);
  const params = new URLSearchParams((search || "").replace(/^\?/, ""));

  if (params.get("gclid") || params.get("gbraid") || params.get("wbraid") || params.get("msclkid")) {
    return { source: "paid", referrerHost: host };
  }
  const medium = (params.get("utm_medium") || "").toLowerCase();
  if (/cpc|ppc|paid|ads?$|display|banner/.test(medium)) return { source: "paid", referrerHost: host };

  if (!host || (ownHost && (host === ownHost || host.endsWith(`.${ownHost}`)))) {
    return { source: "direct", referrerHost: host };
  }
  if (SEARCH_HOSTS.test(host)) return { source: "organic", referrerHost: host };
  if (SOCIAL_HOSTS.test(host)) return { source: "social", referrerHost: host };
  if (/mail\.|outlook\.|gmail\./i.test(host)) return { source: "referral", referrerHost: host };
  return { source: "referral", referrerHost: host };
}

export const SOURCE_LABEL: Record<AnalyticsSource, string> = {
  organic: "جستجوی گوگل (ارگانیک)",
  direct: "ورود مستقیم",
  social: "شبکه‌های اجتماعی",
  referral: "سایت‌های ارجاع‌دهنده",
  paid: "تبلیغات (Paid)",
  other: "سایر منابع",
};

export const DEVICE_LABEL: Record<AnalyticsDevice, string> = {
  mobile: "موبایل",
  desktop: "دسکتاپ",
  tablet: "تبلت",
};
