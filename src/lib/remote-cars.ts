import "server-only";

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/** Base URL of the remote cars API (Windows machine). */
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
    upstream = await fetch(url.toString(), { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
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

  const body = await upstream.arrayBuffer();
  return new NextResponse(body, { status: upstream.status, headers: resHeaders });
}
