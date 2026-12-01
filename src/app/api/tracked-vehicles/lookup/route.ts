import { NextResponse } from "next/server";
import { fail, rateLimited, route } from "@/lib/api";
import { db } from "@/lib/db";
import { lookupSuffixSchema } from "@/lib/validators";
import type { PublicTrackedVehicle } from "@/lib/types";

/**
 * API عمومی استعلام: فقط نام ماشین، همان ۶ رقم شاسی و وضعیت برگردانده می‌شود.
 * نام مالک و شماره تماس هرگز در پاسخ وجود ندارند.
 */
export const GET = route(async (req) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "anonymous";
  if (rateLimited(`tracked-lookup:${ip}`, 12, 60_000)) {
    return fail("تعداد استعلام‌ها بیش از حد مجاز است. لطفاً یک دقیقه‌ی دیگر دوباره تلاش کنید.", 429);
  }

  const suffix = lookupSuffixSchema.parse(req.nextUrl.searchParams.get("suffix") ?? "");
  const found = await db.findTrackedBySuffix(suffix);

  if (found.length === 0) {
    return fail("خودرویی با این ۶ رقم شاسی پیدا نشد. لطفاً شماره را بررسی کنید.", 404);
  }
  if (found.length > 1) {
    return fail("چند خودرو با این ۶ رقم شاسی ثبت شده است؛ برای بررسی با پشتیبانی تماس بگیرید.", 409);
  }

  const v = found[0];
  const payload: PublicTrackedVehicle = { carName: v.carName, chassisSuffix: v.chassisSuffix, status: v.status };
  return NextResponse.json({ success: true, data: payload }, { headers: { "Cache-Control": "no-store" } });
});

export const dynamic = "force-dynamic";
