import { db } from "@/lib/db";
import { fail, ok, route } from "@/lib/api";
import { hideIneligibleDubicarsVehicles, ingestListings, runSync } from "@/lib/importer";
import { ApifyDubicarsError, fetchApifyDubicars } from "@/lib/apify-dubicars";
import type { ImportSettings, ImportSettingsView } from "@/lib/types";

export const maxDuration = 300;

/** تعداد آگهی هر اجرای Apify؛ هر آگهی هزینه دارد، پس سقف پایین نگه داشته می‌شود. */
const APIFY_COUNT_DEFAULT = 30;
const APIFY_TOKEN_MAX = 220;
function clampApifyCount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return APIFY_COUNT_DEFAULT;
  return Math.min(1000, Math.floor(n));
}

/** توکن کامل هرگز به مرورگر برنمی‌گردد؛ فقط وجود و بخشی از آن برای یادآوری. */
function publicImportSettings(settings: ImportSettings): ImportSettingsView {
  const { apifyApiToken, ...rest } = settings;
  const token = (apifyApiToken ?? "").trim();
  return {
    ...rest,
    apifyApiTokenSet: token.length > 0,
    apifyApiTokenHint: token.length > 12 ? `${token.slice(0, 10)}…${token.slice(-4)}` : token ? "••••" : "",
  };
}

/** رشته‌ی خالی یعنی حذف توکن؛ null یعنی مقدار نامعتبر. */
function normalizeApifyToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  if (!token) return "";
  if (token.length < 8 || token.length > APIFY_TOKEN_MAX || /\s/.test(token)) return null;
  return token;
}

export const GET = route(async () => ok(publicImportSettings(await db.getImportSettings())), { admin: true });

export const POST = route(async (req) => {
  const body = (await req.json()) as {
    action?: string;
    enabled?: boolean;
    dryRun?: boolean;
    budgetMs?: number;
    maxPages?: number;
    maxCount?: number;
    apiToken?: string;
  };
  if (body.action === "toggle") {
    return ok(publicImportSettings(await db.saveImportSettings({ enabled: Boolean(body.enabled) })));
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
      return ok({ result, settings: publicImportSettings(await db.getImportSettings()) });
    } catch (e) {
      const message = e instanceof Error ? e.message : "خطای ناشناخته";
      await db.saveImportSettings({ lastError: message });
      // این route فقط برای ادمین است؛ علت عملیاتی را نشان می‌دهیم تا خطای ۵۰۰ مبهم نباشد.
      return fail(`همگام‌سازی DubiCars انجام نشد: ${message}`, 502);
    }
  }
  if (body.action === "apify-config") {
    const patch: Partial<ImportSettings> = {};
    if (body.maxCount !== undefined) patch.apifyMaxCount = clampApifyCount(body.maxCount);
    if (body.apiToken !== undefined) {
      const token = normalizeApifyToken(body.apiToken);
      if (token === null) return fail("توکن Apify معتبر نیست؛ مقدار apify_api_... را بدون فاصله وارد کنید.", 400);
      patch.apifyApiToken = token;
    }
    if (Object.keys(patch).length === 0) return fail("مقداری برای ذخیره ارسال نشد.", 400);
    return ok(publicImportSettings(await db.saveImportSettings(patch)));
  }
  if (body.action === "apify") {
    // این Actor بر اساس تعداد نتیجه هزینه می‌گیرد؛ تعداد از پنل تنظیم می‌شود و همیشه سقف دارد.
    const settings = await db.getImportSettings();
    if (!settings.enabled) return fail("ابتدا همگام‌سازی را فعال کنید.", 400);
    const maxCount = clampApifyCount(body.maxCount ?? settings.apifyMaxCount);
    try {
      const apify = await fetchApifyDubicars({ maxCount, apiToken: settings.apifyApiToken });
      const result = await ingestListings(apify.listings, { dryRun: Boolean(body.dryRun) });
      await db.saveImportSettings({ apifyMaxCount: maxCount });
      return ok({
        result: { ...result, received: apify.received, maxCount },
        settings: publicImportSettings(await db.getImportSettings()),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "خطای ناشناخته";
      await db.saveImportSettings({ lastError: message });
      if (e instanceof ApifyDubicarsError) return fail(message, 422);
      throw e;
    }
  }
  return fail("عملیات نامعتبر است.", 400);
}, { admin: true });
