import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { jobsLeader } from "@/lib/leader";

/**
 * Health check برای Load Balancer / مانیتورینگ.
 * پاسخ عمداً حداقلی است و هیچ دادهٔ حساسی برنمی‌گرداند.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let dbOk = false;
  try {
    dbOk = db.ping ? await db.ping() : Boolean(await db.getRate());
  } catch {
    dbOk = false;
  }

  const leader = jobsLeader.status();
  const body = {
    success: dbOk,
    data: {
      ok: dbOk,
      db: dbOk,
      uptimeSeconds: Math.round(process.uptime()),
      latencyMs: Date.now() - started,
      // برای عیب‌یابی چند instance: کدام نمونه کارهای پس‌زمینه را اجرا می‌کند
      jobsLeader: leader.started ? leader.leader : null,
    },
  };

  return NextResponse.json(body, {
    status: dbOk ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
