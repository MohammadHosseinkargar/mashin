import { db } from "@/lib/db";
import { fail, ok, route } from "@/lib/api";
import { hideIneligibleDubicarsVehicles, ingestListings, runSync } from "@/lib/importer";
import { ApifyDubicarsError, fetchApifyDubicars } from "@/lib/apify-dubicars";
import { ConfirmedSourceChecker, HttpSourceChecker } from "@/lib/vehicle-source-checker";
import type { ImportSettings, ImportSettingsView } from "@/lib/types";

export const maxDuration = 300;

/** تعداد آگهی هر اجرای Apify؛ هر آگهی هزینه دارد، پس سقف پایین نگه داشته می‌شود. */
const APIFY_COUNT_DEFAULT = 30;
/** بیشترین شماره‌ی مجاز در فهرست؛ فراتر از آن یک اجرا هم هزینه‌ی غیرمنطقی دارد. */
const APIFY_POS_MAX = 20_000;
const APIFY_TOKEN_MAX = 220;

function clampApifyCount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return APIFY_COUNT_DEFAULT;
  return Math.min(1000, Math.floor(n));
}

/** شماره‌ی آگهی در فهرست Actor (۱ = اولین آگهی) */
function clampApifyFrom(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(APIFY_POS_MAX, Math.floor(n));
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
    count?: number;
    from?: number;
    apiToken?: string;
    limit?: number;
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
    if (body.maxCount !== undefined || body.count !== undefined) {
      patch.apifyMaxCount = clampApifyCount(body.maxCount ?? body.count);
    }
    if (body.from !== undefined) patch.apifyFrom = clampApifyFrom(body.from);
    if (body.apiToken !== undefined) {
      const token = normalizeApifyToken(body.apiToken);
      if (token === null) return fail("توکن Apify معتبر نیست؛ مقدار apify_api_... را بدون فاصله وارد کنید.", 400);
      patch.apifyApiToken = token;
    }
    if (Object.keys(patch).length === 0) return fail("مقداری برای ذخیره ارسال نشد.", 400);
    return ok(publicImportSettings(await db.saveImportSettings(patch)));
  }
  if (body.action === "apify") {
    // این Actor بر اساس تعداد نتیجه هزینه می‌گیرد و offset ندارد؛ برای رسیدن به بازه‌ی
    // درخواستی باید از ابتدای فهرست تا انتهای بازه خوانده شود، پس هزینه‌ی واقعی را گزارش می‌کنیم.
    const settings = await db.getImportSettings();
    if (!settings.enabled) return fail("ابتدا همگام‌سازی را فعال کنید.", 400);
    const from = clampApifyFrom(body.from ?? settings.apifyFrom);
    const count = clampApifyCount(body.count ?? body.maxCount ?? settings.apifyMaxCount);
    const requested = Math.min(APIFY_POS_MAX, from + count - 1);
    try {
      const apify = await fetchApifyDubicars({ maxCount: requested, skip: from - 1, apiToken: settings.apifyApiToken });
      const result = await ingestListings(apify.listings, { dryRun: Boolean(body.dryRun) });
      // اگر Actor کمتر از خواسته‌ی ما آگهی داد، یعنی فهرست تمام شده است.
      const reachedEnd = apify.billed < requested;
      const coveredTo = Math.max(settings.apifyCoveredTo ?? 0, reachedEnd ? apify.billed : requested);
      await db.saveImportSettings({
        apifyMaxCount: count,
        apifyFrom: reachedEnd ? 1 : requested + 1,
        apifyCoveredTo: coveredTo,
        apifyFullTotal: reachedEnd ? apify.billed : settings.apifyFullTotal ?? 0,
        apifyCycleDone: reachedEnd ? true : settings.apifyCycleDone,
      });
      return ok({
        result: {
          ...result,
          received: apify.received,
          billed: apify.billed,
          requested,
          from,
          to: from + Math.max(0, apify.received) - 1,
          reachedEnd,
        },
        settings: publicImportSettings(await db.getImportSettings()),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "خطای ناشناخته";
      await db.saveImportSettings({ lastError: message });
      if (e instanceof ApifyDubicarsError) return fail(message, 422);
      throw e;
    }
  }
  if (body.action === "apify-prune") {
    // آگهی‌های حذف‌شده را بدون هزینه‌ی Apify پیدا می‌کند: لینک منبع هر خودرو بررسی
    // می‌شود و فقط اگر ۴۰۴ دو بار تأیید شد، از کاتالوگ پنهان می‌شود.
    const limitRaw = Number(body.limit ?? 60);
    const limit = Number.isFinite(limitRaw) ? Math.min(150, Math.max(1, Math.floor(limitRaw))) : 60;
    const checker = new ConfirmedSourceChecker({
      inner: new HttpSourceChecker({ timeoutMs: 8_000, retryDelaysMs: [3_000] }),
      confirmationCount: 2,
      concurrency: 8,
    });
    const { items } = await db.listVehicles({ limit: 20_000 });
    const candidates = items.filter(
      (v) => v.isPublished && String(v.specifications.source ?? "") === "dubicars" && String(v.specifications.sourceUrl ?? ""),
    );
    const batch = candidates.slice(0, limit);
    const started = Date.now();
    let checked = 0;
    let marked = 0;
    for (let i = 0; i < batch.length; i += 8) {
      if (Date.now() - started > 240_000) break;
      const chunk = batch.slice(i, i + 8);
      await Promise.all(
        chunk.map(async (vehicle) => {
          const verdict = await checker.evaluate(vehicle, vehicle.status);
          if (verdict !== "mark") return;
          marked += 1;
          await db.updateVehicle(vehicle.id, { status: "unavailable", isPublished: false });
        }),
      );
      checked += chunk.length;
    }
    return ok({ checked, marked, remaining: Math.max(0, candidates.length - checked) });
  }
  return fail("عملیات نامعتبر است.", 400);
}, { admin: true });
