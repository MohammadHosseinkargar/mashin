import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ok, route } from "@/lib/api";
import { rateSchema } from "@/lib/validators";

/**
 * نرخ برای همهٔ بازدیدکننده‌ها یکسان است؛ کش کوتاه لبه (nginx/CDN) هزاران
 * درخواست تکراری تب‌های باز را از Node و دیتابیس دور می‌کند و کاربر حداکثر
 * چند ثانیه نرخ قدیمی می‌بیند.
 */
export const GET = route(async () => {
  const rate = await db.getRate();
  return NextResponse.json(
    { success: true, data: rate },
    { headers: { "Cache-Control": "public, max-age=5, s-maxage=10, stale-while-revalidate=30" } },
  );
});

export const PUT = route(async (req) => {
  const b = rateSchema.parse(await req.json());
  return ok(await db.setRate(b.rate, b.source, b.isManual));
}, { admin: true });
