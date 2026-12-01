import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { rateLimited } from "@/lib/api";
import { classifySource, isBotUserAgent, parseUserAgent, tehranDay } from "@/lib/analytics";
import type { AnalyticsEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

/** کوکی‌های بی‌نام بازدیدکننده و جلسه (فقط شناسه‌ی تصادفی؛ هیچ داده‌ی شخصی ذخیره نمی‌شود) */
const VISITOR_COOKIE = "garaj_vid";
const VISIT_COOKIE = "garaj_sid";
const VISITOR_MAX_AGE = 60 * 60 * 24 * 365;
const VISIT_MAX_AGE = 60 * 30;

const bodySchema = z.object({
  eventId: z.string().uuid(),
  path: z.string().trim().max(300),
  title: z.string().trim().max(300).optional().default(""),
  referrer: z.string().trim().max(1000).optional().default(""),
  search: z.string().trim().max(500).optional().default(""),
  isBot: z.boolean().optional().default(false),
});

/** مسیر را استاندارد می‌کند: بدون query/hash، بدون اسلش انتهایی */
function normalizePath(raw: string): string | null {
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  const path = raw.split("#")[0].split("?")[0].replace(/\/+$/, "");
  const clean = path || "/";
  if (clean.startsWith("/api/") || clean.startsWith("/_next/") || clean.startsWith("/admin")) return null;
  return clean.slice(0, 300);
}

function readCookie(req: NextRequest, name: string): string | undefined {
  const value = req.cookies.get(name)?.value;
  return value && /^[0-9a-f-]{20,40}$/i.test(value) ? value : undefined;
}

export async function POST(req: NextRequest) {
  // حریم خصوصی: اگر کاربر Do Not Track را فعال کرده باشد هیچ چیزی ثبت نمی‌شود.
  if (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (rateLimited(`analytics:${ip}`, 120, 60_000)) {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  let payload: z.infer<typeof bodySchema>;
  try {
    const raw = await req.text();
    if (raw.length > 4000) return NextResponse.json({ success: false }, { status: 413 });
    payload = bodySchema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ success: false }, { status: 400 });
  }

  const path = normalizePath(payload.path);
  if (!path) return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

  const ua = req.headers.get("user-agent") ?? "";
  const bot = payload.isBot || isBotUserAgent(ua);
  const viewport = Number(req.headers.get("sec-ch-viewport-width") ?? "") || undefined;
  const { device, os, browser } = parseUserAgent(ua, viewport);

  const isAdmin = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  const { source, referrerHost } = classifySource(payload.referrer, payload.search, req.nextUrl.hostname);

  const existingVisitor = readCookie(req, VISITOR_COOKIE);
  const existingSession = readCookie(req, VISIT_COOKIE);
  const visitorId = existingVisitor ?? crypto.randomUUID();
  const sessionId = existingSession ?? crypto.randomUUID();

  const event: AnalyticsEvent = {
    id: payload.eventId,
    occurredAt: new Date().toISOString(),
    day: tehranDay(),
    path,
    title: payload.title.slice(0, 300),
    source,
    referrerHost,
    device,
    os,
    browser,
    sessionId,
    visitorId,
    isNewVisitor: !existingVisitor,
    isBot: bot,
    isAdmin,
  };

  try {
    // ذخیره‌سازی با شناسه‌ی یکتای رویداد انجام می‌شود؛ ارسال دوباره آمار را تکرار نمی‌کند.
    await db.recordAnalyticsEvent(event);
  } catch (error) {
    // ثبت آمار هرگز نباید تجربه‌ی کاربر سایت را مختل کند.
    console.error("[analytics] record failed", error);
  }

  const res = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (!existingVisitor && !bot) {
    res.cookies.set(VISITOR_COOKIE, visitorId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: VISITOR_MAX_AGE });
  }
  if (!existingSession && !bot) {
    res.cookies.set(VISIT_COOKIE, sessionId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: VISIT_MAX_AGE });
  }
  return res;
}
