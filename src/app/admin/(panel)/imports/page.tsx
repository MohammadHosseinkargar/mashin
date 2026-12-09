"use client";

import { CheckCircle2, DownloadCloud, Filter, FlaskConical, KeyRound, RefreshCw, ShieldCheck, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin-shell";
import { Button, ConfirmModal, Field, Input, Spinner, Switch } from "@/components/ui";
import { api } from "@/lib/client-api";
import { formatDateTime, toFa } from "@/lib/format";
import type { ImportSettingsView } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

interface Result {
  accepted?: number;
  created: number;
  updated: number;
  unchanged: number;
  images: number;
  pages: number;
  dryRun: boolean;
  total: number;
  cursorPage: number;
  totalPages: number;
  totalResults: number;
  done: boolean;
  blocked: boolean;
  budgetHit: boolean;
}

interface ApifyResult {
  received: number;
  billed: number;
  requested: number;
  from: number;
  to: number;
  reachedEnd: boolean;
  created: number;
  updated: number;
  unchanged: number;
  known: number;
  images: number;
}

interface PruneResult {
  checked: number;
  marked: number;
  remaining: number;
}

const APIFY_COUNT_DEFAULT = 30;
/** قیمت Actor برای هر آگهی (دلار)؛ برای نمایش هزینه‌ی تقریبی پیش از اجرا */
const APIFY_PRICE_PER_LISTING = 0.005;
/** بیشترین شماره‌ی مجاز؛ هم‌راستا با سقف سرور */
const APIFY_POS_MAX = 20_000;

function countFrom(raw: string): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return APIFY_COUNT_DEFAULT;
  return Math.min(1000, n);
}

function positionFrom(raw: string): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(APIFY_POS_MAX, n);
}

export default function ImportsPage() {
  const { data, loading, error, setData } = useResource<ImportSettingsView>("/api/admin/imports");
  const [busy, setBusy] = useState<"sync" | "dry" | "reconcile" | "apify" | "apify-token" | "apify-prune" | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [apifyResult, setApifyResult] = useState<ApifyResult | null>(null);
  const [pruneResult, setPruneResult] = useState<PruneResult | null>(null);
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const [fromDraft, setFromDraft] = useState<string | null>(null);
  const [tokenDraft, setTokenDraft] = useState<string | null>(null);
  const [confirmApify, setConfirmApify] = useState(false);
  const countValue = countDraft ?? String(data?.apifyMaxCount ?? APIFY_COUNT_DEFAULT);
  const fromValue = fromDraft ?? String(data?.apifyFrom ?? 1);
  const apifyCount = countFrom(countValue);
  const apifyFrom = positionFrom(fromValue);
  const apifyTo = Math.min(APIFY_POS_MAX, apifyFrom + apifyCount - 1);
  const cost = (apifyTo * APIFY_PRICE_PER_LISTING).toFixed(2);

  async function toggle(enabled: boolean) {
    try { setData(await api<ImportSettingsView>("/api/admin/imports", { method: "POST", json: { action: "toggle", enabled } })); }
    catch (e) { toast.error(e instanceof Error ? e.message : "انجام نشد."); }
  }
  async function sync(dryRun: boolean) {
    setBusy(dryRun ? "dry" : "sync");
    try {
      const r = await api<{ result: Result; settings: ImportSettingsView }>("/api/admin/imports", { method: "POST", json: { action: "sync", dryRun } });
      setResult(r.result); setData(r.settings);
      toast.success(
        dryRun
          ? "اجرای آزمایشی انجام شد (چیزی ذخیره نشد)."
          : r.result.done
            ? "چرخه‌ی کامل صفحه‌ها همگام‌سازی شد."
            : "یک دسته همگام‌سازی شد؛ ادامه‌ی خودکار با worker و هر ۱۰ دقیقه."
      );
    } catch (e) { toast.error(e instanceof Error ? e.message : "همگام‌سازی ناموفق بود."); }
    finally { setBusy(null); }
  }
  /** بازه‌ی ذخیره‌شده را نگه می‌دارد تا اجرای بعدی از همان‌جا ادامه دهد. */
  async function saveApifyRange() {
    if (!data) return;
    if (apifyCount === data.apifyMaxCount && apifyFrom === data.apifyFrom) return;
    try {
      setData(await api<ImportSettingsView>("/api/admin/imports", {
        method: "POST",
        json: { action: "apify-config", maxCount: apifyCount, from: apifyFrom },
      }));
    } catch (e) { toast.error(e instanceof Error ? e.message : "ذخیره‌ی بازه ناموفق بود."); }
  }
  /** توکن را تغییر می‌دهد یا با مقدار خالی پاک می‌کند؛ پنل فقط نسخه‌ی پوشانده را پس می‌گیرد. */
  async function saveApifyToken(value: string) {
    setBusy("apify-token");
    try {
      const saved = await api<ImportSettingsView>("/api/admin/imports", { method: "POST", json: { action: "apify-config", apiToken: value } });
      setData(saved);
      setTokenDraft(null);
      toast.success(saved.apifyApiTokenSet ? "توکن Apify ذخیره شد." : "توکن Apify حذف شد.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "ذخیره‌ی توکن ناموفق بود."); }
    finally { setBusy(null); }
  }
  async function runApify() {
    setConfirmApify(false);
    setBusy("apify");
    try {
      const r = await api<{ result: ApifyResult; settings: ImportSettingsView }>("/api/admin/imports", {
        method: "POST",
        json: { action: "apify", from: apifyFrom, count: apifyCount },
      });
      setApifyResult(r.result); setData(r.settings);
      toast.success(
        `${toFa(r.result.received)} آگهی از بازه‌ی ${toFa(r.result.from)} تا ${toFa(Math.max(r.result.from, r.result.to))} دریافت شد: ` +
        `${toFa(r.result.created)} جدید، ${toFa(r.result.updated)} به‌روزرسانی، ${toFa(r.result.known)} از قبل موجود.`
      );
    } catch (e) { toast.error(e instanceof Error ? e.message : "دریافت از Apify ناموفق بود."); }
    finally { setBusy(null); }
  }
  async function pruneRemoved() {
    setBusy("apify-prune");
    try {
      const r = await api<PruneResult>("/api/admin/imports", { method: "POST", json: { action: "apify-prune", limit: 60 } });
      setPruneResult(r);
      toast.success(`${toFa(r.checked)} آگهی بررسی شد؛ ${toFa(r.marked)} آگهی حذف‌شده از کاتالوگ پنهان شد.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "بررسی آگهی‌های حذف‌شده ناموفق بود."); }
    finally { setBusy(null); }
  }
  async function reconcile() {
    setBusy("reconcile");
    try {
      const r = await api<{ hidden: number }>("/api/admin/imports", { method: "POST", json: { action: "reconcile-filter" } });
      toast.success(`${toFa(r.hidden)} خودروی خارج از فیلتر از کاتالوگ پنهان شد.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "پاک‌سازی ناموفق بود."); }
    finally { setBusy(null); }
  }
  if (loading) return <div className="grid place-items-center py-24"><Spinner className="size-8" /></div>;
  if (error || !data) return <p className="rounded-xl bg-rose/10 p-4 text-rose">{error ?? "خطا"}</p>;

  return (
    <>
      <PageHeader
        title="همگام‌سازی خودروها"
        text="دریافت خودکار همه‌ی آگهی‌های Dubicars (عکس، قیمت و مشخصات) و انتشار مستقیم در کاتالوگ؛ صفحه‌ها با cursor چرخه‌ای پیش می‌روند. برای به‌روزرسانی خودکار هر ۱۰ دقیقه، listings:worker را اجرا کنید."
      />
      <p className="mb-5 max-w-4xl rounded-xl bg-gold/10 p-4 text-sm leading-6 text-gold">
        همگام‌سازی Dubicars و دریافت Apify خاموش است؛ خودروها فقط از API سرور راه دور وارد می‌شوند (صفحه‌ی «ماشین‌های API»).
      </p>
      <div className="grid max-w-4xl gap-6 lg:grid-cols-2">
        <section className="card-surface space-y-5 rounded-3xl p-6">
          <div className="flex items-center justify-between"><div><h2 className="font-black">فعال‌سازی</h2><p className="mt-1 text-xs text-muted">برای اجرای همگام‌سازی باید فعال باشد.</p></div><Switch checked={data.enabled} onChange={toggle} label="فعال‌سازی همگام‌سازی" /></div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => sync(false)} loading={busy === "sync"} disabled={!data.enabled || busy !== null}><DownloadCloud className="size-5" />شروع همگام‌سازی</Button>
            <Button variant="outline" onClick={() => sync(true)} loading={busy === "dry"} disabled={!data.enabled || busy !== null}><FlaskConical className="size-5" />اجرای آزمایشی</Button>
            <Button variant="outline" onClick={reconcile} loading={busy === "reconcile"} disabled={busy !== null}><Filter className="size-5" />اعمال فیلتر بر داده‌های قبلی</Button>
          </div>
          {result && (
            <div className="flex items-start gap-3 rounded-xl bg-mint/10 p-4 text-sm text-mint">
              <CheckCircle2 className="size-5 shrink-0" />
              <div className="space-y-1">
                <p>
                  {result.dryRun ? "آزمایشی: " : ""}
                  {toFa(result.pages ?? 0)} صفحه ({toFa(result.total ?? result.accepted ?? 0)} آگهی): {toFa(result.created)} جدید، {toFa(result.updated)} به‌روزرسانی، {toFa(result.unchanged)} بدون تغییر
                  {result.images ? `، ${toFa(result.images)} تصویر تازه` : ""}.
                </p>
                {result.totalPages > 0 && (
                  <p className="text-muted">
                    پیشرفت چرخه: صفحه‌ی {toFa(result.cursorPage)} از {toFa(result.totalPages)} ({toFa(result.totalResults)} نتیجه در Dubicars)
                    {result.done && " — چرخه کامل شد"}
                  </p>
                )}
                {result.blocked && (
                  <p className="text-rose">Dubicars درخواست را مسدود کرد؛ اجرای بعدی از همین صفحه ادامه می‌دهد.</p>
                )}
              </div>
            </div>
          )}
        </section>
        <section className="card-surface space-y-3 rounded-3xl p-6 text-sm">
          <h2 className="flex items-center gap-2 font-black"><RefreshCw className="size-5 text-gold" />آمار</h2>
          {[
            ["آخرین همگام‌سازی", formatDateTime(data.lastSyncAt)],
            ["پیشرفت چرخه", data.totalPages > 0 ? `${toFa(data.cursorPage)} از ${toFa(data.totalPages)} صفحه` : "شروع نشده"],
            ["کل نتایج Dubicars", data.totalResults > 0 ? toFa(data.totalResults) : "—"],
            ["مجموع واردشده", toFa(data.totalImported)],
            ["مجموع به‌روزرسانی", toFa(data.totalUpdated)],
          ].map(([l, v]) => (
            <div key={l} className="flex justify-between rounded-xl bg-white/4 px-4 py-3"><span className="text-muted">{l}</span><span className="font-bold">{v}</span></div>
          ))}
          {data.lastError && <p className="rounded-xl bg-rose/10 p-3 text-rose">آخرین خطا: {data.lastError}</p>}
        </section>
      </div>
      <section className="card-surface mt-6 max-w-4xl space-y-4 rounded-3xl p-6">
        <div>
          <h2 className="flex items-center gap-2 font-black"><Zap className="size-5 text-gold" />دریافت دستی از Apify</h2>
          <p className="mt-1 text-xs leading-6 text-muted">
            این Actor بر اساس تعداد آگهی هزینه می‌گیرد؛ تعداد را کم بگذارید تا اعتبارتان کنترل شود. اجرای بزرگ ممکن است در سقف ۵ دقیقه‌ای پاسخ قطع شود، ولی هزینه‌ی آن کامل حساب می‌شود.
          </p>
        </div>
        <div className="space-y-3 rounded-2xl border border-white/10 p-4">
          <Field
            label="توکن Apify"
            hint={
              data.apifyApiTokenSet
                ? `توکن ذخیره‌شده: ${data.apifyApiTokenHint} — برای تغییر، توکن تازه را وارد و ذخیره کنید.`
                : "توکن فقط در سرور ذخیره می‌شود و کامل نمایش داده نمی‌شود؛ جایگزین APIFY_API_TOKEN در env است."
            }
            className="w-full"
          >
            <Input
              type="password" dir="ltr" autoComplete="off" spellCheck={false}
              value={tokenDraft ?? ""}
              onChange={(e) => setTokenDraft(e.target.value)}
              placeholder={data.apifyApiTokenSet ? data.apifyApiTokenHint : "apify_api_..."}
              disabled={busy !== null}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => void saveApifyToken(tokenDraft ?? "")}
              loading={busy === "apify-token"}
              disabled={busy !== null || !(tokenDraft ?? "").trim()}
            >
              <KeyRound className="size-5" />ذخیره توکن
            </Button>
            {data.apifyApiTokenSet && (
              <Button variant="outline" onClick={() => void saveApifyToken("")} disabled={busy !== null}>
                حذف توکن
              </Button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field
            label="از آگهی شماره"
            hint={`اجرای بعدی خودکار از ${toFa(data.apifyFrom)} شروع می‌شود`}
            className="w-full sm:w-40"
          >
            <Input
              type="number" inputMode="numeric" min={1} max={APIFY_POS_MAX} step={1} dir="ltr"
              value={fromValue}
              onChange={(e) => setFromDraft(e.target.value)}
              onBlur={() => void saveApifyRange()}
              disabled={busy !== null}
            />
          </Field>
          <Field
            label="تعداد در این اجرا"
            hint={`بازه: ${toFa(apifyFrom)} تا ${toFa(apifyTo)}`}
            className="w-full sm:w-44"
          >
            <Input
              type="number" inputMode="numeric" min={1} max={1000} step={1} dir="ltr"
              value={countValue}
              onChange={(e) => setCountDraft(e.target.value)}
              onBlur={() => void saveApifyRange()}
              disabled={busy !== null}
            />
          </Field>
          <Button variant="outline" onClick={() => setConfirmApify(true)} loading={busy === "apify"} disabled={!data.enabled || busy !== null}>
            <Zap className="size-5" />دریافت این بازه
          </Button>
        </div>
        <p className="rounded-xl bg-gold/10 p-3 text-xs leading-6 text-gold">
          Actor انتخابی offset ندارد و همیشه از آگهی شماره ۱ می‌خواند؛ برای رسیدن به بازه‌ی {toFa(apifyFrom)} تا {toFa(apifyTo)}، {toFa(apifyTo)} آگهی از ابتدای فهرست خوانده و هزینه می‌شود (حدود {toFa(cost)} دلار). آگهی‌های تکراری دوباره در سایت ساخته نمی‌شوند و تصاویرشان دانلود نمی‌شود، ولی هزینه‌ی Apify همچنان بر اساس تعداد خوانده‌شده است.
        </p>
        <div className="grid gap-2 rounded-2xl bg-white/4 p-4 text-sm sm:grid-cols-3">
          <div><p className="text-xs text-muted">پوشش تا شماره</p><p className="font-bold">{data.apifyCoveredTo > 0 ? toFa(data.apifyCoveredTo) : "—"}</p></div>
          <div><p className="text-xs text-muted">کل فهرست</p><p className="font-bold">{data.apifyFullTotal > 0 ? toFa(data.apifyFullTotal) : "نامشخص"}</p></div>
          <div><p className="text-xs text-muted">وضعیت چرخه</p><p className="font-bold">{data.apifyCycleDone ? "کامل شد — اجرای بعدی فقط برای تغییرات" : "در جریان"}</p></div>
        </div>
        {!data.enabled && <p className="text-xs text-faint">برای اجرا، ابتدا «فعال‌سازی همگام‌سازی» را روشن کنید.</p>}
        {apifyResult && (
          <div className="flex items-start gap-3 rounded-xl bg-mint/10 p-4 text-sm text-mint">
            <CheckCircle2 className="size-5 shrink-0" />
            <div className="space-y-1">
              <p>
                بازه‌ی {toFa(apifyResult.from)} تا {toFa(Math.max(apifyResult.from, apifyResult.to))}: {toFa(apifyResult.received)} آگهی ({toFa(apifyResult.billed)} آگهی خوانده شد): {toFa(apifyResult.created)} جدید، {toFa(apifyResult.updated)} به‌روزرسانی، {toFa(apifyResult.unchanged)} بدون تغییر، {toFa(apifyResult.known)} از قبل موجود
                {apifyResult.images ? `، ${toFa(apifyResult.images)} تصویر تازه` : ""}.
              </p>
              {apifyResult.reachedEnd && <p className="text-muted">انتهای فهرست Apify رسید؛ شماره‌ی شروع برای چرخه‌ی بعد به ۱ برگشت.</p>}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-4">
          <Button variant="outline" onClick={() => void pruneRemoved()} loading={busy === "apify-prune"} disabled={busy !== null}>
            <ShieldCheck className="size-5" />بررسی آگهی‌های حذف‌شده
          </Button>
          <p className="text-xs leading-6 text-faint">
            رایگان و بدون Apify: لینک منبع آگهی‌های منتشرشده بررسی می‌شود و فقط اگر ۴۰۴ دو بار تأیید شد از کاتالوگ پنهان می‌شوند. هر کلیک تا ۶۰ آگهی را بررسی می‌کند.
          </p>
        </div>
        {pruneResult && (
          <p className="rounded-xl bg-mint/10 p-3 text-sm text-mint">
            {toFa(pruneResult.checked)} آگهی بررسی شد؛ {toFa(pruneResult.marked)} آگهی حذف‌شده پنهان شد
            {pruneResult.remaining > 0 ? `؛ ${toFa(pruneResult.remaining)} آگهی هنوز بررسی نشده است.` : "؛ همه‌ی آگهی‌ها بررسی شدند."}
          </p>
        )}
      </section>
      <ConfirmModal
        open={confirmApify}
        onClose={() => setConfirmApify(false)}
        onConfirm={runApify}
        title="دریافت از Apify"
        confirmLabel="شروع و پرداخت هزینه"
        loading={busy === "apify"}
        message={`بازه‌ی ${toFa(apifyFrom)} تا ${toFa(apifyTo)}: Actor از ابتدای فهرست می‌خواند و برای ${toFa(apifyTo)} آگهی حدود ${toFa(cost)} دلار از اعتبار شما مصرف می‌کند. ادامه می‌دهید؟`}
      />
    </>
  );
}
