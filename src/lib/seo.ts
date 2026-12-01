import "server-only";
import type { Metadata } from "next";
import { db } from "./db";
import { DEFAULT_OG_IMAGE, SITE_NAME, type PageSeoDefaults } from "./seo-defaults";
export { SITE_NAME } from "./seo-defaults";

/** آدرس پایه‌ی سایت؛ همه‌ی canonical و Open Graph از همین ساخته می‌شوند */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://trnm-east.ir").replace(/\/+$/, "");

export function absoluteUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const path = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${SITE_URL}${path}`;
}

export interface ResolvedSeo {
  path: string;
  title: string;
  description: string;
  keywords: string;
  ogImage: string;
  canonical: string;
  noindex: boolean;
  /** true یعنی مدیر این صفحه را از پنل ویرایش کرده است */
  overridden: boolean;
}

/**
 * متادیتای نهایی یک صفحه = مقادیر پیش‌فرض کد + بازنویسی ذخیره‌شده در دیتابیس.
 * این تابع هم در تولید متادیتا و هم در ابزار بررسی سئو استفاده می‌شود.
 */
export async function resolveSeo(path: string, defaults: PageSeoDefaults): Promise<ResolvedSeo> {
  const override = await db.getSeoPage(path).catch(() => null);
  const pick = (value: string | undefined, fallback: string) => (value && value.trim() ? value.trim() : fallback);
  return {
    path,
    title: pick(override?.title, defaults.title),
    description: pick(override?.description, defaults.description),
    keywords: pick(override?.keywords, defaults.keywords),
    ogImage: pick(override?.ogImage, DEFAULT_OG_IMAGE),
    canonical: override?.canonical?.trim() ? absoluteUrl(override.canonical.trim()) : absoluteUrl(path),
    noindex: override?.noindex ?? false,
    overridden: Boolean(override),
  };
}

interface PageMetadataOptions {
  /** تصاویر اختصاصی صفحه (مثلاً عکس خودرو)؛ اگر نباشد تصویر Open Graph پیش‌فرض استفاده می‌شود */
  images?: string[];
  /** نوع محتوا در Open Graph */
  ogType?: "website" | "article";
  /** صفحه به‌صورت پیش‌فرض noindex باشد (مثل صفحات داخلی پنل) */
  noindex?: boolean;
}

/** ساخت Metadata کامل با canonical، Open Graph و Twitter Card */
export async function pageMetadata(path: string, defaults: PageSeoDefaults, options: PageMetadataOptions = {}): Promise<Metadata> {
  const seo = await resolveSeo(path, defaults);
  const images = (options.images?.length ? options.images : [seo.ogImage]).map(absoluteUrl);
  const noindex = options.noindex ?? seo.noindex;

  return {
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords || undefined,
    alternates: { canonical: seo.canonical },
    robots: noindex ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      type: options.ogType ?? "website",
      locale: "fa_IR",
      siteName: SITE_NAME,
      url: seo.canonical,
      title: seo.title,
      description: seo.description,
      images: images.map((url) => ({ url, width: 1200, height: 630, alt: seo.title })),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      images,
    },
  };
}

/** مسیرهایی که مدیر آن‌ها را noindex کرده است (برای حذف از sitemap) */
export async function noindexPaths(): Promise<Set<string>> {
  const pages = await db.listSeoPages().catch(() => []);
  return new Set(pages.filter((p) => p.noindex).map((p) => p.path));
}
