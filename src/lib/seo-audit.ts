import "server-only";
import { db } from "./db";
import { SITE_URL } from "./seo";

/**
 * بررسی واقعی سلامت سئوی سایت: صفحه‌های عمومی سایت خوانده و عنوان، توضیحات، هدینگ‌ها،
 * canonical، داده‌ی ساختاریافته، تصاویر، robots و sitemap بررسی می‌شوند.
 * این امتیاز یک شاخص داخلی است و امتیاز رسمی گوگل نیست.
 */

export type CheckStatus = "pass" | "warn" | "fail";

export interface SeoCheck {
  id: string;
  label: string;
  category: "فنی" | "محتوا" | "ساختار" | "تصاویر و لینک";
  status: CheckStatus;
  detail: string;
  fix: string;
  pages: string[];
  weight: number;
}

export interface SeoAudit {
  origin: string;
  auditedAt: string;
  pagesAudited: number;
  score: number;
  checks: SeoCheck[];
  categories: { id: string; label: string; score: number; max: number }[];
  notes: string[];
  elapsedMs: number;
}

interface PageReport {
  path: string;
  status: number;
  title: string;
  description: string;
  h1Count: number;
  canonical: string;
  lang: string;
  dir: string;
  ogTitle: boolean;
  ogDescription: boolean;
  ogImage: boolean;
  twitterCard: boolean;
  jsonLdTypes: string[];
  images: number;
  imagesMissingAlt: number;
  imagesEmptyAlt: number;
  noindex: boolean;
  links: string[];
  viewport: boolean;
}

const CACHE_MS = 10 * 60_000;
const cache = globalThis as unknown as { __seoAudit?: { key: string; at: number; result: SeoAudit } };

const weightOf: Record<string, number> = {
  https: 5,
  robots: 5,
  sitemap: 5,
  title: 15,
  description: 15,
  h1: 10,
  canonical: 10,
  structured: 10,
  images: 10,
  links: 10,
  indexability: 5,
};

const FIX: Record<string, string> = {
  https: "دامنه را فقط با HTTPS و گواهی معتبر سرو کنید و HTTP را به HTTPS ریدایرکت کنید.",
  robots: "فایل robots.txt را از مسیر /robots.txt سرو کنید، sitemap را معرفی کنید و مسیرهای عمومی را نبندید.",
  sitemap: "sitemap پویا باید همه‌ی صفحه‌های منتشرشده را فهرست کند؛ صفحه‌های noindex را از آن حذف کنید.",
  title: "برای هر صفحه یک عنوان یکتا بین ۲۰ تا ۶۵ نویسه بنویسید که موضوع اصلی صفحه را توصیف کند.",
  description: "برای هر صفحه توضیحات متای یکتا و ترغیب‌کننده بین ۷۰ تا ۱۶۵ نویسه بنویسید.",
  h1: "در هر صفحه دقیقاً یک h1 با موضوع اصلی صفحه داشته باشید و عنوان‌های بخش‌ها را h2/h3 کنید.",
  canonical: "برای هر صفحه آدرس canonical مطلق و یکتا تنظیم کنید تا محتوای تکراری ایجاد نشود.",
  structured: "داده‌ی ساختاریافته‌ی Organization، WebSite، BreadcrumbList و Product را مطابق محتوای واقعی صفحه اضافه کنید.",
  images: "برای همه‌ی تصاویر محتوایی متن جایگزین توصیفی (ALT) بنویسید؛ تصاویر تزئینی را با alt خالی مشخص کنید.",
  links: "لینک‌های خراب را اصلاح یا به آدرس جدید ریدایرکت کنید تا اعتبار لینک‌های داخلی حفظ شود.",
  indexability: "صفحه‌هایی که نباید در گوگل دیده شوند را noindex کنید و از sitemap بیرون بگذارید؛ صفحه‌های عمومی را ایندکس‌پذیر نگه دارید.",
};

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  if (!match) return null;
  return match[2] ?? match[3] ?? match[4] ?? "";
}

function metaContent(html: string, key: "name" | "property", value: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if ((attr(tag, key) ?? "").toLowerCase() === value.toLowerCase()) return decodeEntities(attr(tag, "content") ?? "");
  }
  return "";
}

function analyzeHtml(path: string, status: number, html: string): PageReport {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const description = metaContent(html, "name", "description");
  const robots = metaContent(html, "name", "robots").toLowerCase();
  const canonicalTag = (html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i) ?? [])[0] ?? "";
  const canonical = canonicalTag ? decodeEntities(attr(canonicalTag, "href") ?? "") : "";
  const htmlTag = (html.match(/<html\b[^>]*>/i) ?? [])[0] ?? "";

  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  let imagesMissingAlt = 0;
  let imagesEmptyAlt = 0;
  for (const img of imgs) {
    const alt = attr(img, "alt");
    if (alt === null) imagesMissingAlt += 1;
    else if (!alt.trim()) imagesEmptyAlt += 1;
  }

  const jsonLdTypes: string[] = [];
  for (const block of html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) ?? []) {
    const body = block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "");
    try {
      const parsed = JSON.parse(body) as unknown;
      const visit = (node: unknown) => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== "object") return;
        const type = (node as Record<string, unknown>)["@type"];
        if (typeof type === "string") jsonLdTypes.push(type);
        else if (Array.isArray(type)) type.forEach((t) => typeof t === "string" && jsonLdTypes.push(t));
        const graph = (node as Record<string, unknown>)["@graph"];
        if (graph) visit(graph);
      };
      visit(parsed);
    } catch {
      // JSON-LD نامعتبر: در بررسی ساختار به‌عنوان نبود داده شمرده می‌شود
    }
  }

  const hrefs = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]));

  return {
    path,
    status,
    title,
    description,
    h1Count: (html.match(/<h1\b/gi) ?? []).length,
    canonical,
    lang: (attr(htmlTag, "lang") ?? "").toLowerCase(),
    dir: (attr(htmlTag, "dir") ?? "").toLowerCase(),
    ogTitle: Boolean(metaContent(html, "property", "og:title")),
    ogDescription: Boolean(metaContent(html, "property", "og:description")),
    ogImage: Boolean(metaContent(html, "property", "og:image")),
    twitterCard: Boolean(metaContent(html, "name", "twitter:card")),
    jsonLdTypes,
    images: imgs.length,
    imagesMissingAlt,
    imagesEmptyAlt,
    noindex: /noindex/.test(robots),
    links: hrefs,
    viewport: Boolean(metaContent(html, "name", "viewport")),
  };
}

async function fetchPage(origin: string, path: string): Promise<PageReport | null> {
  try {
    const res = await fetch(`${origin}${path}`, {
      redirect: "follow",
      cache: "no-store",
      headers: { "user-agent": "GarajSeoAudit/1.0 (+internal audit)", accept: "text/html" },
      signal: AbortSignal.timeout(12_000),
    });
    const html = await res.text();
    if (!html.includes("<html")) return null;
    return analyzeHtml(path, res.status, html);
  } catch {
    return null;
  }
}

async function checkUrl(origin: string, path: string): Promise<boolean> {
  try {
    const res = await fetch(`${origin}${path}`, {
      redirect: "follow",
      cache: "no-store",
      method: "GET",
      headers: { "user-agent": "GarajSeoAudit/1.0 (+internal audit)" },
      signal: AbortSignal.timeout(10_000),
    });
    return res.status < 400;
  } catch {
    return false;
  }
}

function buildCheck(id: string, status: CheckStatus, detail: string, pages: string[] = []): SeoCheck {
  const labels: Record<string, { label: string; category: SeoCheck["category"] }> = {
    https: { label: "HTTPS و امنیت اتصال", category: "فنی" },
    robots: { label: "فایل robots.txt", category: "فنی" },
    sitemap: { label: "نقشه‌ی سایت (sitemap.xml)", category: "فنی" },
    title: { label: "عنوان (Title) صفحه‌ها", category: "محتوا" },
    description: { label: "توضیحات متا (Meta Description)", category: "محتوا" },
    h1: { label: "ساختار هدینگ‌ها (H1)", category: "محتوا" },
    canonical: { label: "آدرس Canonical", category: "ساختار" },
    structured: { label: "داده‌ی ساختاریافته (Schema)", category: "ساختار" },
    images: { label: "متن جایگزین تصاویر (ALT)", category: "تصاویر و لینک" },
    links: { label: "لینک‌های خراب داخلی", category: "تصاویر و لینک" },
    indexability: { label: "وضعیت ایندکس شدن", category: "فنی" },
  };
  const meta = labels[id];
  return {
    id,
    label: meta.label,
    category: meta.category,
    status,
    detail,
    fix: FIX[id],
    pages: pages.slice(0, 20),
    weight: weightOf[id] ?? 5,
  };
}

async function runAudit(origin: string): Promise<SeoAudit> {
  const started = Date.now();
  const notes: string[] = [];

  // صفحه‌های ثابت مهم + نمونه‌ای از خودروهای منتشرشده
  const paths = ["/", "/catalog", "/about", "/contact", "/vehicle-status", "/privacy", "/transport-request"];
  try {
    const { items } = await db.listVehicles({ publishedOnly: true, limit: 3, sort: "newest" });
    for (const vehicle of items) paths.push(`/catalog/${vehicle.id}`);
  } catch {
    notes.push("خواندن کاتالوگ برای نمونه‌گیری صفحه‌ی خودرو ممکن نشد.");
  }

  const [reports, robotsRes, sitemapRes] = await Promise.all([
    Promise.all(paths.map((path) => fetchPage(origin, path))),
    fetch(`${origin}/robots.txt`, { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      .then(async (res) => ({ ok: res.ok, body: await res.text() }))
      .catch(() => ({ ok: false, body: "" })),
    fetch(`${origin}/sitemap.xml`, { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      .then(async (res) => ({ ok: res.ok, body: await res.text() }))
      .catch(() => ({ ok: false, body: "" })),
  ]);

  const pages = reports.filter((r): r is PageReport => Boolean(r));
  if (pages.length === 0) {
    notes.push("هیچ صفحه‌ای قابل خواندن نبود؛ آدرس سایت و در دسترس بودن سرور را بررسی کنید.");
  }

  const checks: SeoCheck[] = [];

  // HTTPS
  checks.push(
    origin.startsWith("https://")
      ? buildCheck("https", "pass", "سایت روی HTTPS سرو می‌شود.")
      : buildCheck("https", "fail", "سایت روی HTTP سرو می‌شود؛ گوگل HTTPS را ترجیح می‌دهد و داده‌ی کاربر محافظت نمی‌شود."),
  );

  // robots.txt
  const robotsBody = robotsRes.body;
  if (!robotsRes.ok || !robotsBody.trim()) {
    checks.push(buildCheck("robots", "fail", "فایل robots.txt در دسترس نیست."));
  } else {
    const blocksAll = /Disallow:\s*\/\s*$/im.test(robotsBody) && !/Allow:\s*\//i.test(robotsBody);
    const hasSitemap = /Sitemap:\s*https?:\/\//i.test(robotsBody);
    checks.push(
      blocksAll
        ? buildCheck("robots", "fail", "robots.txt خزش کل سایت را می‌بندد (Disallow: /).")
        : hasSitemap
          ? buildCheck("robots", "pass", "robots.txt در دسترس است، خزش سایت باز و sitemap معرفی شده است.")
          : buildCheck("robots", "warn", "robots.txt خزش را نمی‌بندد اما آدرس sitemap را معرفی نکرده است."),
    );
  }

  // sitemap.xml
  const sitemapUrls = sitemapRes.body.match(/<loc>/g)?.length ?? 0;
  const indexablePages = pages.filter((p) => !p.noindex);
  if (!sitemapRes.ok || !/<urlset|<sitemapindex/i.test(sitemapRes.body)) {
    checks.push(buildCheck("sitemap", "fail", "sitemap.xml در دسترس نیست یا معتبر نیست."));
  } else if (sitemapUrls < indexablePages.length) {
    checks.push(buildCheck("sitemap", "warn", `sitemap فقط ${sitemapUrls} آدرس دارد؛ صفحه‌های مهم سایت باید در آن باشند.`));
  } else {
    checks.push(buildCheck("sitemap", "pass", `sitemap معتبر است و ${sitemapUrls} آدرس در آن ثبت شده است.`));
  }

  // عنوان‌ها
  const titleProblems = pages.filter((p) => !p.title || p.title.length < 20 || p.title.length > 65).map((p) => p.path);
  checks.push(
    pages.length === 0
      ? buildCheck("title", "fail", "صفحه‌ای برای بررسی عنوان خوانده نشد.")
      : titleProblems.length === 0
        ? buildCheck("title", "pass", `عنوان همه‌ی ${pages.length} صفحه‌ی بررسی‌شده مناسب است.`)
        : buildCheck("title", titleProblems.length === pages.length ? "fail" : "warn", `${titleProblems.length} صفحه عنوان خالی یا خارج از بازه‌ی ۲۰ تا ۶۵ نویسه دارد.`, titleProblems),
  );

  // توضیحات متا
  const descProblems = pages.filter((p) => !p.description || p.description.length < 70 || p.description.length > 165).map((p) => p.path);
  checks.push(
    pages.length === 0
      ? buildCheck("description", "fail", "صفحه‌ای برای بررسی توضیحات متا خوانده نشد.")
      : descProblems.length === 0
        ? buildCheck("description", "pass", `توضیحات متای همه‌ی ${pages.length} صفحه‌ی بررسی‌شده مناسب است.`)
        : buildCheck(
            "description",
            pages.some((p) => !p.description) ? "fail" : descProblems.length === pages.length ? "fail" : "warn",
            `${descProblems.length} صفحه توضیحات متای ندارد یا طول آن خارج از بازه‌ی ۷۰ تا ۱۶۵ نویسه است.`,
            descProblems,
          ),
  );

  // هدینگ‌ها
  const h1Problems = pages.filter((p) => p.h1Count !== 1).map((p) => p.path);
  checks.push(
    h1Problems.length === 0
      ? buildCheck("h1", "pass", "هر صفحه دقیقاً یک h1 دارد.")
      : buildCheck("h1", pages.some((p) => p.h1Count === 0) ? "fail" : "warn", `${h1Problems.length} صفحه h1 ندارد یا بیش از یکی دارد.`, h1Problems),
  );

  // canonical
  const canonicalProblems = pages.filter((p) => !p.canonical || !p.canonical.startsWith(origin)).map((p) => p.path);
  checks.push(
    canonicalProblems.length === 0
      ? buildCheck("canonical", "pass", "همه‌ی صفحه‌های بررسی‌شده canonical معتبر دارند.")
      : buildCheck("canonical", canonicalProblems.length === pages.length ? "fail" : "warn", `${canonicalProblems.length} صفحه canonical ندارد یا آدرس آن با دامنه هم‌خوان نیست.`, canonicalProblems),
  );

  // داده‌ی ساختاریافته
  const structuredOk = pages.filter((p) => p.jsonLdTypes.length > 0).length;
  const hasTypes = new Set(pages.flatMap((p) => p.jsonLdTypes));
  const wanted = ["Organization", "WebSite", "BreadcrumbList"];
  const missingCore = wanted.filter((t) => !hasTypes.has(t));
  checks.push(
    structuredOk === 0
      ? buildCheck("structured", "fail", "هیچ داده‌ی ساختاریافته‌ای در صفحه‌ها پیدا نشد.")
      : missingCore.length === 0
        ? buildCheck("structured", "pass", `داده‌ی ساختاریافته در ${structuredOk} صفحه پیدا شد (${[...hasTypes].slice(0, 6).join("، ")}).`)
        : buildCheck("structured", "warn", `داده‌ی ساختاریافته هست اما این نوع‌ها یافت نشد: ${missingCore.join("، ")}.`, pages.filter((p) => p.jsonLdTypes.length === 0).map((p) => p.path)),
  );

  // تصاویر
  const imgMissing = pages.reduce((sum, p) => sum + p.imagesMissingAlt, 0);
  const imgEmpty = pages.reduce((sum, p) => sum + p.imagesEmptyAlt, 0);
  const imgPages = pages.filter((p) => p.imagesMissingAlt > 0).map((p) => p.path);
  checks.push(
    imgMissing === 0 && imgEmpty === 0
      ? buildCheck("images", "pass", "همه‌ی تصاویر متن جایگزین دارند.")
      : buildCheck("images", imgMissing > 0 ? "fail" : "warn", `${imgMissing} تصویر بدون ALT و ${imgEmpty} تصویر با ALT خالی در صفحه‌های بررسی‌شده وجود دارد.`, imgPages),
  );

  // لینک‌های خراب
  const internal = new Set<string>();
  for (const page of pages) {
    for (const href of page.links) {
      if (!href.startsWith("/") || href.startsWith("//")) continue;
      const clean = href.split("#")[0].split("?")[0].replace(/\/+$/, "") || "/";
      if (clean.startsWith("/api") || clean.startsWith("/admin") || clean.startsWith("/_next") || clean.startsWith("/uploads")) continue;
      if (/\.(png|jpg|jpeg|webp|svg|ico|pdf|xml|txt|zip|css|js)$/i.test(clean)) continue;
      internal.add(clean);
    }
  }
  const linkTargets = [...internal].slice(0, 20);
  const linkResults = await Promise.all(linkTargets.map(async (path) => ({ path, ok: await checkUrl(origin, path) })));
  const broken = linkResults.filter((r) => !r.ok).map((r) => r.path);
  checks.push(
    linkTargets.length === 0
      ? buildCheck("links", "pass", "لینک داخلی قابل بررسی پیدا نشد.")
      : broken.length === 0
        ? buildCheck("links", "pass", `${linkTargets.length} لینک داخلی بررسی شد و همه سالم بودند.`)
        : buildCheck("links", "fail", `${broken.length} لینک داخلی خطا می‌دهد.`, broken),
  );

  // ایندکس‌پذیری
  const noindexPages = pages.filter((p) => p.noindex).map((p) => p.path);
  const notFound = pages.filter((p) => p.status >= 400).map((p) => p.path);
  checks.push(
    notFound.length > 0
      ? buildCheck("indexability", "fail", `${notFound.length} صفحه‌ی مهم سایت با خطای HTTP پاسخ می‌دهد.`, notFound)
      : noindexPages.length > 0
        ? buildCheck("indexability", "warn", `${noindexPages.length} صفحه‌ی مهم noindex است و در گوگل نمایش داده نمی‌شود.`, noindexPages)
        : buildCheck("indexability", "pass", "صفحه‌های مهم سایت ایندکس‌پذیر هستند."),
  );

  const compare: Record<string, string> = {
    "/": SITE_URL,
  };
  void compare;

  const max = checks.reduce((sum, c) => sum + c.weight, 0) || 100;
  const earned = checks.reduce((sum, c) => sum + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  const score = Math.round((earned / max) * 100);

  const categoryIds: SeoCheck["category"][] = ["فنی", "محتوا", "ساختار", "تصاویر و لینک"];
  const categories = categoryIds.map((label, index) => {
    const list = checks.filter((c) => c.category === label);
    const catMax = list.reduce((sum, c) => sum + c.weight, 0);
    const catEarned = list.reduce((sum, c) => sum + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
    return { id: `cat-${index}`, label, score: catMax ? Math.round((catEarned / catMax) * 100) : 100, max: catMax };
  });

  notes.push("این امتیاز یک شاخص داخلی از بررسی فنی همین سایت است، نه امتیاز رسمی گوگل.");

  return {
    origin,
    auditedAt: new Date().toISOString(),
    pagesAudited: pages.length,
    score,
    checks,
    categories,
    notes,
    elapsedMs: Date.now() - started,
  };
}

/** اجرای بررسی با کش کوتاه‌مدت تا هر بار بازکردن پنل، خزش کامل انجام نشود */
export async function getSeoAudit(origin: string, options: { force?: boolean } = {}): Promise<SeoAudit> {
  const key = origin.replace(/\/+$/, "");
  const hit = cache.__seoAudit;
  if (!options.force && hit && hit.key === key && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = await runAudit(key);
  cache.__seoAudit = { key, at: Date.now(), result };
  return result;
}
