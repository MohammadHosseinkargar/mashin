import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { noindexPaths } from "@/lib/seo";

/** نقشهٔ سایت نیازی به تازگی ثانیه‌ای ندارد؛ یک ساعت کش کافی است. */
export const revalidate = 3600;
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://trnm-east.ir").replace(/\/$/, "");

/** پایگاه‌داده در هر کوئری حداکثر ۵۰۰ رکورد می‌دهد؛ پس خودروها صفحه‌به‌صفحه خوانده می‌شوند. */
const PAGE_SIZE = 500;
const MAX_VEHICLES = 20000;

const STATIC_PAGES: { path: string; entry: MetadataRoute.Sitemap[number] }[] = [
  { path: "/", entry: { url: `${SITE}/`, changeFrequency: "daily", priority: 1 } },
  { path: "/catalog", entry: { url: `${SITE}/catalog`, changeFrequency: "daily", priority: 0.9 } },
  { path: "/vehicle-status", entry: { url: `${SITE}/vehicle-status`, changeFrequency: "weekly", priority: 0.7 } },
  { path: "/transport-request", entry: { url: `${SITE}/transport-request`, changeFrequency: "weekly", priority: 0.7 } },
  { path: "/about", entry: { url: `${SITE}/about`, changeFrequency: "monthly", priority: 0.6 } },
  { path: "/contact", entry: { url: `${SITE}/contact`, changeFrequency: "monthly", priority: 0.6 } },
  { path: "/privacy", entry: { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.3 } },
];

/** همهٔ خودروهای منتشرشده، صفحه‌به‌صفحه تا سقف MAX_VEHICLES. */
async function publishedVehicleEntries(): Promise<MetadataRoute.Sitemap> {
  const out: MetadataRoute.Sitemap = [];
  try {
    for (let offset = 0; offset < MAX_VEHICLES; offset += PAGE_SIZE) {
      const { items } = await db.listVehicles({ publishedOnly: true, limit: PAGE_SIZE, offset, sort: "newest" });
      for (const v of items) {
        out.push({ url: `${SITE}/catalog/${v.id}`, lastModified: v.updatedAt, changeFrequency: "weekly", priority: 0.7 });
      }
      if (items.length < PAGE_SIZE) break;
    }
  } catch {
    // خطای دیتابیس نباید کل نقشهٔ سایت را از بین ببرد؛ صفحه‌های ثابت بازگردانده می‌شوند.
  }
  return out;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [hidden, vehicles] = await Promise.all([noindexPaths().catch(() => new Set<string>()), publishedVehicleEntries()]);
  // صفحه‌هایی که مدیر noindex کرده است نباید در sitemap باشند.
  const pages = STATIC_PAGES.filter((p) => !hidden.has(p.path)).map((p) => p.entry);
  return [...pages, ...vehicles.filter((v) => !hidden.has(new URL(v.url).pathname))];
}
