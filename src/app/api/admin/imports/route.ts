import { db } from "@/lib/db";
import { fail, ok, route } from "@/lib/api";
import { hideIneligibleDubicarsVehicles, ingestListings, runSync } from "@/lib/importer";
import { ApifyDubicarsError, fetchApifyDubicars } from "@/lib/apify-dubicars";

export const maxDuration = 300;

export const GET = route(async () => ok(await db.getImportSettings()), { admin: true });

export const POST = route(async (req) => {
  const body = (await req.json()) as {
    action?: string;
    enabled?: boolean;
    dryRun?: boolean;
    budgetMs?: number;
    maxPages?: number;
  };
  if (body.action === "toggle") {
    return ok(await db.saveImportSettings({ enabled: Boolean(body.enabled) }));
  }
  if (body.action === "reconcile-filter") {
    return ok(await hideIneligibleDubicarsVehicles());
  }
  if (body.action === "sync") {
    const settings = await db.getImportSettings();
    if (!settings.enabled) return fail("ابتدا همگام‌سازی را فعال کنید.", 400);
    const num = (v: unknown, min: number, max: number): number | undefined => {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) return undefined;
      return Math.min(max, Math.max(min, Math.floor(n)));
    };
    try {
      const result = await runSync({
        dryRun: Boolean(body.dryRun),
        budgetMs: num(body.budgetMs, 10_000, 180_000),
        maxPages: num(body.maxPages, 0, 2000),
      });
      return ok({ result, settings: await db.getImportSettings() });
    } catch (e) {
      await db.saveImportSettings({ lastError: e instanceof Error ? e.message : "خطای ناشناخته" });
      throw e;
    }
  }
  if (body.action === "apify") {
    // این Actor بر اساس تعداد نتیجه هزینه می‌گیرد؛ اجرای پیش‌فرض ۱٬۰۰۰ آگهی برمی‌گرداند.
    // بنابراین برای جلوگیری از مصرف ناخواسته‌ی اعتبار، تا زمانی که صریحاً فعال نشود قفل است.
    if (process.env.APIFY_ALLOW_PAID_RUNS?.trim().toLowerCase() !== "true") {
      return fail("دریافت Apify برای کنترل هزینه غیرفعال است. همگام‌سازی معمول را استفاده کنید.", 403);
    }
    const settings = await db.getImportSettings();
    if (!settings.enabled) return fail("ابتدا همگام‌سازی را فعال کنید.", 400);
    try {
      const apify = await fetchApifyDubicars();
      const result = await ingestListings(apify.listings, { dryRun: Boolean(body.dryRun) });
      return ok({ result: { ...result, received: apify.received }, settings: await db.getImportSettings() });
    } catch (e) {
      const message = e instanceof Error ? e.message : "خطای ناشناخته";
      await db.saveImportSettings({ lastError: message });
      if (e instanceof ApifyDubicarsError) return fail(message, 422);
      throw e;
    }
  }
  return fail("عملیات نامعتبر است.", 400);
}, { admin: true });
