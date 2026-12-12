import "server-only";

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/** Base URL of the remote cars API (Windows machine). */
export type RemoteCar = Record<string, unknown>;

/** Timeout for a single upstream request (the remote API needs ~20ms per car). */
const UPSTREAM_TIMEOUT_MS = 30_000;
/**
 * اندازه‌ی صفحه برای همگام‌سازی. با ۱۰۰۰ خودرو هر صفحه ~۵ ثانیه است و کل
 * فید ۲۰ هزارتایی در ~۲۰ درخواست (حدود ۱٫۵ دقیقه) خوانده می‌شود؛ با ۲۵۰
 * خودرو همین کار بیش از ۱۰ دقیقه طول می‌کشید و همگام‌سازی هرگز تازه نمی‌شد.
 */
export const REMOTE_PAGE_SIZE = 1000;
/** مهلت هر درخواست صفحه؛ صفحه‌ی ۱۰۰۰تایی ممکن است ۱۵ مگابایت باشد. */
const PAGE_TIMEOUT_MS = 90_000;
/** تعداد صفحه‌هایی که هم‌زمان از فید خوانده می‌شوند. */
const PAGE_CONCURRENCY = 4;

export function remoteCarsBase(): string {
  return (process.env.REMOTE_CARS_API_URL || "http://185.215.247.26:3000").replace(/\/+$/, "");
}

/** Bearer token for the remote cars API. */
export function remoteCarsToken(): string {
  return (process.env.REMOTE_CARS_API_TOKEN || "6dfd0c13c6e4d2f421f41c29b8bfd78a7794d59a76fd107139ca30a50179788a").trim();
}

/**
 * Proxy a request to the remote cars API, forwarding query params and
 * If-None-Match, and passing through status/ETag/body (including 304).
 */
export async function proxyRemoteCars(req: NextRequest, upstreamPath: string): Promise<NextResponse> {
  const base = remoteCarsBase();
  const token = remoteCarsToken();
  const url = new URL(upstreamPath, base + "/");
  req.nextUrl.searchParams.forEach((v, k) => url.searchParams.set(k, v));

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const inm = req.headers.get("if-none-match");
  if (inm) headers["If-None-Match"] = inm;

  let upstream: Response;
  try {
    upstream = await fetch(url.toString(), { headers, cache: "no-store", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[remote-cars] fetch failed:", url.toString(), msg);
    const friendly = /abort|timeout/i.test(msg)
      ? "پاسخی از سرور ماشین‌ها دریافت نشد (timeout). دسترسی شبکه/فایروال سرور راه دور را بررسی کنید."
      : `ارتباط با سرور ماشین‌ها برقرار نشد: ${msg}`;
    return NextResponse.json(
      { success: false, error: friendly },
      { status: 502 }
    );
  }

  const resHeaders = new Headers();
  const etag = upstream.headers.get("etag");
  if (etag) resHeaders.set("ETag", etag);
  const ct = upstream.headers.get("content-type");
  if (ct) resHeaders.set("Content-Type", ct);

  if (upstream.status === 304) {
    return new NextResponse(null, { status: 304, headers: resHeaders });
  }

  try {
    const body = await upstream.arrayBuffer();
    return new NextResponse(body, { status: upstream.status, headers: resHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[remote-cars] body read failed:", url.toString(), msg);
    return NextResponse.json(
      { success: false, error: "پاسخ سرور ماشین‌ها کامل دریافت نشد (timeout). لطفاً دوباره تلاش کنید." },
      { status: 502 }
    );
  }
}

export interface RemoteCarsFetchResult {
  cars: RemoteCar[];
  /** ETag فید؛ برای درخواست بعدی با If-None-Match */
  etag: string | null;
  /** فید از آخرین اجرا تغییری نکرده است (304) */
  notModified: boolean;
}

/** Fetch all cars from the remote cars API (server-side), paginating with limit/offset. */
export async function fetchAllRemoteCars(
  options: { etag?: string | null; signal?: AbortSignal } = {}
): Promise<RemoteCarsFetchResult> {
  const base = remoteCarsBase();
  const token = remoteCarsToken();
  const PAGE = REMOTE_PAGE_SIZE;
  const timeout = () => options.signal ?? AbortSignal.timeout(PAGE_TIMEOUT_MS);

  type Page = { items: RemoteCar[]; returned: number; total: number; notModified: boolean };
  let etag: string | null = null;

  const fetchPage = async (offset: number): Promise<Page> => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (offset === 0 && options.etag) headers["If-None-Match"] = options.etag;
    const url = new URL("/api/cars", base + "/");
    url.searchParams.set("limit", String(PAGE));
    url.searchParams.set("offset", String(offset));
    let res: Response;
    try {
      res = await fetch(url.toString(), { headers, cache: "no-store", signal: timeout() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(/abort|timeout/i.test(msg) ? "پاسخی از سرور ماشین‌ها دریافت نشد (timeout)." : `ارتباط با سرور ماشین‌ها برقرار نشد: ${msg}`);
    }
    if (res.status === 304) return { items: [], returned: 0, total: 0, notModified: true };
    if (!res.ok) {
      let detail = "";
      try { const j = await res.json(); detail = j?.error || ""; } catch {}
      throw new Error(detail || `خطا در دریافت از API ماشین‌ها (HTTP ${res.status})`);
    }
    if (offset === 0) etag = res.headers.get("etag");
    const json = (await res.json()) as { cars?: RemoteCar[]; returned?: number; count?: number };
    const items = (json?.cars ?? []) as RemoteCar[];
    const returned = Number(json?.returned);
    const total = Number(json?.count);
    return {
      items,
      returned: Number.isFinite(returned) ? returned : items.length,
      total: Number.isFinite(total) ? total : 0,
      notModified: false,
    };
  };

  // صفحه‌ی اول قیمت/ETag را می‌دهد و تعداد کل را معلوم می‌کند.
  const first = await fetchPage(0);
  if (first.notModified) return { cars: [], etag: options.etag ?? null, notModified: true };
  const all: RemoteCar[] = [...first.items];
  if (first.returned < PAGE || first.items.length === 0) {
    return { cars: all, etag, notModified: false };
  }

  // ادامه‌ی صفحه‌ها با تعداد محدود درخواست هم‌زمان؛ ترتیب نوشتن مهم نیست چون
  // کلید یکتا externalId است و تکرار داخل فید حذف می‌شود.
  const total = first.total > 0 ? first.total : 0;
  const offsets: number[] = [];
  if (total > 0) {
    for (let o = PAGE; o < total; o += PAGE) offsets.push(o);
  }

  if (offsets.length === 0) {
    // بدون count، همان مسیر سری قبلی: صفحه‌به‌صفحه تا صفحه‌ی ناقص.
    let offset = PAGE;
    while (offset < 10_000_000) {
      const page = await fetchPage(offset);
      if (page.items.length === 0) break;
      all.push(...page.items);
      if (page.returned < PAGE) break;
      offset += PAGE;
    }
    return { cars: all, etag, notModified: false };
  }

  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(PAGE_CONCURRENCY, offsets.length) }, async () => {
      while (cursor < offsets.length) {
        const index = cursor++;
        const page = await fetchPage(offsets[index]);
        if (page.items.length === 0) return;
        all.push(...page.items);
      }
    })
  );
  return { cars: all, etag, notModified: false };
}
