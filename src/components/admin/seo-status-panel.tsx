"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, CheckCircle2, ExternalLink, Gauge, Globe2, Loader2, RefreshCw, Search, ShieldCheck,
  XCircle, Save, Plug, BarChart3,
} from "lucide-react";
import { Button, Field, Input, Spinner, Switch } from "@/components/ui";
import { api } from "@/lib/client-api";
import { cn, formatDateTime, toFa } from "@/lib/format";
import { ScoreRing } from "./charts";
import type { SeoCheck, SeoAudit } from "@/lib/seo-audit";
import type { SeoIntegrations } from "@/lib/types";

interface GscData {
  siteUrl: string;
  days: number;
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  series: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
  queries: { query: string; clicks: number; impressions: number; ctr: number; position: number }[];
  pages: { page: string; clicks: number; impressions: number; ctr: number; position: number }[];
}

interface GoogleResponse {
  settings: SeoIntegrations;
  credentials: { serviceAccount: boolean; pageSpeedKey: boolean };
  setupSteps: string[];
  gsc: { configured: boolean; connected: boolean; error: string | null; data: GscData | null; index: { urls: number; indexed: number; notIndexed: number; results: { url: string; verdict: string; coverageState: string }[] } | null };
  ga4: { configured: boolean; connected: boolean; error: string | null; data: { activeUsers5: number; activeUsers30: number; pageViews5: number } | null };
  psi: { configured: boolean; connected: boolean; error: string | null; data: { performanceScore: number | null; lcpMs: number | null; cls: number | null; inpMs: number | null; ttfbMs: number | null; strategy: string } | null };
  measuredAt: string;
}

const faPercent = (value: number) => `${new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 }).format(value * 100)}٪`;
const faDecimal = (value: number) => new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
const faMs = (ms: number | null) => (ms === null ? "—" : `${toFa(Math.round(ms / 100) / 10)} ثانیه`);

export function SeoStatusPanel() {
  const [audit, setAudit] = useState<SeoAudit | null>(null);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [google, setGoogle] = useState<GoogleResponse | null>(null);
  const [googleLoading, setGoogleLoading] = useState(true);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadAudit = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setAuditLoading(true);
    try {
      const data = await api<SeoAudit>(`/api/admin/seo/audit${force ? "?refresh=1" : ""}`);
      setAudit(data);
      setAuditError(null);
    } catch (e) {
      setAuditError(e instanceof Error ? e.message : "اجرای بررسی سئو ناموفق بود.");
    } finally {
      setAuditLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadGoogle = useCallback(async () => {
    setGoogleLoading(true);
    try {
      const data = await api<GoogleResponse>("/api/admin/seo/google?days=28");
      setGoogle(data);
      setGoogleError(null);
    } catch (e) {
      setGoogleError(e instanceof Error ? e.message : "دریافت وضعیت سرویس‌های گوگل ناموفق بود.");
    } finally {
      setGoogleLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit();
    void loadGoogle();
  }, [loadAudit, loadGoogle]);

  const critical = audit?.checks.filter((c) => c.status === "fail") ?? [];
  const warnings = audit?.checks.filter((c) => c.status === "warn") ?? [];
  const passed = audit?.checks.filter((c) => c.status === "pass") ?? [];

  return (
    <div className="space-y-6">
      {/* امتیاز سلامت سئو */}
      <section className="card-surface rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black"><ShieldCheck className="size-5 text-gold" /> امتیاز سلامت سئو</h2>
            <p className="mt-1 max-w-2xl text-xs leading-6 text-muted">
              این امتیاز از بررسی واقعی صفحه‌های همین سایت (عنوان، توضیحات متا، هدینگ‌ها، canonical، داده‌ی ساختاریافته، تصاویر، robots، sitemap و لینک‌ها) محاسبه می‌شود و امتیاز رسمی گوگل نیست.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadAudit(true)} loading={refreshing}>
            <RefreshCw className="size-4" /> بررسی دوباره
          </Button>
        </div>

        {auditError && <p className="mt-4 rounded-xl border border-rose/30 bg-rose/10 p-3 text-sm text-rose">{auditError}</p>}

        {auditLoading && !audit ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-[auto_1fr]"><div className="skeleton size-32 rounded-full" /><div className="skeleton h-32 rounded-2xl" /></div>
        ) : audit ? (
          <>
            <div className="mt-6 grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
              <ScoreRing score={audit.score} label="از ۱۰۰ (شاخص داخلی)" />
              <div className="space-y-3">
                {audit.categories.map((cat) => (
                  <div key={cat.id}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-muted">{cat.label}</span>
                      <span className="font-bold">{toFa(cat.score)}٪</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${Math.max(cat.score, 2)}%`,
                          background: cat.score >= 80 ? "#34d6b0" : cat.score >= 55 ? "#f6bd4f" : "#ff5d73",
                        }}
                      />
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap gap-4 pt-2 text-[11px] text-faint">
                  <span>{toFa(audit.pagesAudited)} صفحه بررسی شد</span>
                  <span>آخرین بررسی: {formatDateTime(audit.auditedAt)}</span>
                  <span>{toFa(Math.round(audit.elapsedMs / 100) / 10)} ثانیه</span>
                </div>
              </div>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <SummaryTile tone="rose" icon={<XCircle className="size-4" />} label="مشکلات بحرانی" value={critical.length} />
              <SummaryTile tone="gold" icon={<AlertTriangle className="size-4" />} label="نیازمند بهبود" value={warnings.length} />
              <SummaryTile tone="mint" icon={<CheckCircle2 className="size-4" />} label="موارد تأییدشده" value={passed.length} />
            </div>

            <div className="mt-6 space-y-4">
              {critical.length > 0 && <CheckGroup title="مشکلات بحرانی" checks={critical} defaultOpen />}
              {warnings.length > 0 && <CheckGroup title="موارد نیازمند بهبود" checks={warnings} defaultOpen />}
              {passed.length > 0 && <CheckGroup title="موارد تأییدشده" checks={passed} />}
            </div>

            <p className="mt-4 text-[11px] leading-6 text-faint">{audit.notes.join(" ")}</p>
          </>
        ) : null}
      </section>

      {/* ابزارهای گوگل */}
      {googleError && <p className="rounded-xl border border-rose/30 bg-rose/10 p-4 text-sm text-rose">{googleError}</p>}

      {googleLoading && !google ? (
        <div className="grid gap-4 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-40 rounded-3xl" />)}</div>
      ) : google ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <ConnectionCard
              title="Google Search Console"
              icon={<Search className="size-5" />}
              configured={google.gsc.configured}
              connected={google.gsc.connected}
              error={google.gsc.error}
              detail={google.gsc.data ? `${toFa(google.gsc.data.totals.clicks)} کلیک در ${toFa(google.gsc.data.days)} روز اخیر` : undefined}
            />
            <ConnectionCard
              title="Google Analytics 4"
              icon={<BarChart3 className="size-5" />}
              configured={google.ga4.configured}
              connected={google.ga4.connected}
              error={google.ga4.error}
              detail={google.ga4.data ? `${toFa(google.ga4.data.activeUsers30)} کاربر فعال (۳۰ دقیقه)` : undefined}
            />
            <ConnectionCard
              title="PageSpeed Insights"
              icon={<Gauge className="size-5" />}
              configured={google.psi.configured}
              connected={google.psi.connected}
              error={google.psi.error}
              detail={google.psi.data?.performanceScore !== null && google.psi.data ? `امتیاز کارایی موبایل: ${toFa(google.psi.data.performanceScore ?? 0)}` : undefined}
            />
          </div>

          {/* داده‌ی واقعی Search Console */}
          {google.gsc.connected && google.gsc.data && <SearchConsoleCard data={google.gsc.data} index={google.gsc.index} />}

          {/* Core Web Vitals واقعی */}
          {google.psi.connected && google.psi.data && (
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <h2 className="mb-1 flex items-center gap-2 font-black"><Gauge className="size-5 text-gold" /> Core Web Vitals (داده‌ی واقعی PageSpeed)</h2>
              <p className="mb-5 text-xs text-muted">اندازه‌گیری آزمایشگاهی گوگل برای صفحه‌ی اصلی، نسخه‌ی {google.psi.data.strategy === "mobile" ? "موبایل" : "دسکتاپ"}.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Metric label="LCP" value={faMs(google.psi.data.lcpMs)} hint="هدف: زیر ۲٫۵ ثانیه" tone={(google.psi.data.lcpMs ?? 9999) <= 2500 ? "mint" : "rose"} />
                <Metric label="CLS" value={google.psi.data.cls === null ? "—" : faDecimal(google.psi.data.cls)} hint="هدف: زیر ۰٫۱" tone={(google.psi.data.cls ?? 1) <= 0.1 ? "mint" : "rose"} />
                <Metric label="INP" value={google.psi.data.inpMs === null ? "—" : `${toFa(Math.round(google.psi.data.inpMs))} ms`} hint="هدف: زیر ۲۰۰ میلی‌ثانیه" tone={(google.psi.data.inpMs ?? 9999) <= 200 ? "mint" : "rose"} />
                <Metric label="TTFB" value={`${toFa(Math.round((google.psi.data.ttfbMs ?? 0) / 10) / 100)} ثانیه`} hint="پاسخ سرور" tone="gold" />
              </div>
            </section>
          )}

          {/* تنظیمات اتصال */}
          <IntegrationForm google={google} onSaved={setGoogle} />
        </>
      ) : null}
    </div>
  );
}

function SummaryTile({ tone, icon, label, value }: { tone: "rose" | "gold" | "mint"; icon: React.ReactNode; label: string; value: number }) {
  const map = { rose: "bg-rose/10 text-rose border-rose/25", gold: "bg-gold/10 text-gold border-gold/25", mint: "bg-mint/10 text-mint border-mint/25" };
  return (
    <div className={cn("flex items-center gap-3 rounded-2xl border p-3.5", map[tone])}>
      {icon}
      <div><p className="text-xl font-black">{toFa(value)}</p><p className="text-[11px] opacity-80">{label}</p></div>
    </div>
  );
}

function CheckGroup({ title, checks, defaultOpen }: { title: string; checks: SeoCheck[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 bg-white/4 px-4 py-3 text-sm font-bold">
        <span>{title} <span className="text-xs font-normal text-muted">({toFa(checks.length)})</span></span>
        <span className="text-xs text-muted">{open ? "بستن" : "نمایش"}</span>
      </button>
      {open && (
        <ul className="divide-y divide-line/60">
          {checks.map((check) => (
            <li key={check.id} className="space-y-1.5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                {check.status === "pass" ? <CheckCircle2 className="size-4 text-mint" /> : check.status === "warn" ? <AlertTriangle className="size-4 text-gold" /> : <XCircle className="size-4 text-rose" />}
                <span className="text-sm font-bold">{check.label}</span>
                <span className="rounded-full bg-white/6 px-2 py-0.5 text-[10px] text-muted">{check.category}</span>
              </div>
              <p className="text-xs leading-6 text-muted">{check.detail}</p>
              {check.status !== "pass" && <p className="rounded-lg bg-white/4 p-2 text-[11px] leading-6 text-faint">پیشنهاد رفع: {check.fix}</p>}
              {check.pages.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {check.pages.map((page) => (
                    <a key={page} href={page} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded bg-white/5 px-2 py-0.5 text-[10px] text-muted hover:text-gold" dir="ltr">
                      {page}<ExternalLink className="size-2.5" />
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConnectionCard({ title, icon, configured, connected, error, detail }: { title: string; icon: React.ReactNode; configured: boolean; connected: boolean; error: string | null; detail?: string }) {
  const state = connected ? "متصل" : configured ? "در انتظار دسترسی" : "تنظیم نشده";
  return (
    <div className="card-surface rounded-3xl p-5">
      <div className="flex items-center justify-between">
        <span className="grid size-10 place-items-center rounded-2xl bg-gold/12 text-gold">{icon}</span>
        <span className={cn("rounded-full border px-2.5 py-0.5 text-[10px] font-semibold", connected ? "border-mint/30 bg-mint/12 text-mint" : configured ? "border-gold/30 bg-gold/12 text-gold" : "border-line bg-white/5 text-muted")}>
          {state}
        </span>
      </div>
      <h3 className="mt-3 text-sm font-bold">{title}</h3>
      {detail && connected ? <p className="mt-1 text-xs text-muted">{detail}</p> : <p className="mt-1 text-[11px] leading-6 text-faint">{error ?? (configured ? "در حال بررسی دسترسی…" : "برای اتصال، شناسه‌ی سرویس و کلید سرور لازم است.")}</p>}
    </div>
  );
}

function SearchConsoleCard({ data, index }: { data: GscData; index: GoogleResponse["gsc"]["index"] }) {
  const [sort, setSort] = useState<{ key: "clicks" | "impressions" | "position"; dir: "asc" | "desc" }>({ key: "clicks", dir: "desc" });
  const rows = useMemo(() => {
    const list = [...data.queries];
    return list.sort((a, b) => (sort.dir === "desc" ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]));
  }, [data.queries, sort]);

  return (
    <section className="card-surface rounded-3xl p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-black"><Search className="size-5 text-gold" /> وضعیت ایندکس و کلمات کلیدی گوگل</h2>
        <span className="text-[11px] text-faint">{toFa(data.days)} روز اخیر · {formatDateTime(new Date().toISOString())}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="کلیک‌ها" value={toFa(data.totals.clicks)} hint="از Search Console" tone="gold" />
        <Metric label="نمایش (Impression)" value={toFa(data.totals.impressions)} hint="در نتایج گوگل" tone="sky" />
        <Metric label="میانگین CTR" value={faPercent(data.totals.ctr)} hint="نسبت کلیک به نمایش" tone="mint" />
        <Metric label="میانگین رتبه" value={faDecimal(data.totals.position)} hint="جایگاه متوسط" tone="gold" />
      </div>

      {index && index.urls > 0 && (
        <div className="mt-5 rounded-2xl border border-line bg-white/3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">وضعیت ایندکس (نمونه‌ی {toFa(index.urls)} آدرس)</p>
            <p className="text-[11px] text-faint">گوگل شمار کل صفحه‌های ایندکس‌شده را از API برنمی‌گرداند؛ این بخش نمونه‌ای از URL Inspection است.</p>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-xl bg-mint/10 px-3 py-2 text-xs"><span>ایندکس‌شده</span><span className="font-black text-mint">{toFa(index.indexed)}</span></div>
            <div className="flex items-center justify-between rounded-xl bg-rose/10 px-3 py-2 text-xs"><span>ایندکس‌نشده</span><span className="font-black text-rose">{toFa(index.notIndexed)}</span></div>
          </div>
          <ul className="mt-3 space-y-1.5">
            {index.results.map((row) => (
              <li key={row.url} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="max-w-[70%] truncate text-muted" dir="ltr">{row.url}</span>
                <span className={cn("rounded px-1.5 py-0.5", row.verdict === "PASS" ? "bg-mint/12 text-mint" : "bg-rose/12 text-rose")}>{row.coverageState || row.verdict}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-xs text-faint">
              <th className="p-2 text-start font-medium">کلمه کلیدی</th>
              <SortHead label="کلیک" active={sort.key === "clicks"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "clicks", dir: s.key === "clicks" && s.dir === "desc" ? "asc" : "desc" }))} />
              <SortHead label="نمایش" active={sort.key === "impressions"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "impressions", dir: s.key === "impressions" && s.dir === "desc" ? "asc" : "desc" }))} />
              <th className="p-2 text-start font-medium">CTR</th>
              <SortHead label="میانگین رتبه" active={sort.key === "position"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "position", dir: s.key === "position" && s.dir === "desc" ? "asc" : "desc" }))} />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.query} className="border-t border-line/60">
                <td className="max-w-[260px] truncate p-2" dir="auto">{row.query}</td>
                <td className="p-2 font-bold">{toFa(row.clicks)}</td>
                <td className="p-2">{toFa(row.impressions)}</td>
                <td className="p-2 text-muted">{faPercent(row.ctr)}</td>
                <td className="p-2">{faDecimal(row.position)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-xs text-muted">در این بازه کلمه‌ی کلیدی ثبت نشده است.</p>}
      </div>
    </section>
  );
}

function SortHead({ label, active, dir, onClick }: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void }) {
  return (
    <th className="p-2 text-start font-medium">
      <button onClick={onClick} className={cn("inline-flex items-center gap-1", active ? "text-gold" : "hover:text-ink")}>
        {label}{active && <span className="text-[9px]">{dir === "desc" ? "▼" : "▲"}</span>}
      </button>
    </th>
  );
}

function Metric({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: "gold" | "mint" | "sky" | "rose" }) {
  const color = { gold: "text-gold", mint: "text-mint", sky: "text-[#9db0ff]", rose: "text-rose" }[tone];
  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-3.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cn("mt-1 text-xl font-black", color)}>{value}</p>
      <p className="mt-0.5 text-[10px] text-faint">{hint}</p>
    </div>
  );
}

function IntegrationForm({ google, onSaved }: { google: GoogleResponse; onSaved: (next: GoogleResponse) => void }) {
  const [form, setForm] = useState({
    gscSiteUrl: google.settings.gscSiteUrl,
    ga4PropertyId: google.settings.ga4PropertyId,
    ga4MeasurementId: google.settings.ga4MeasurementId,
    pageSpeedUrl: google.settings.pageSpeedUrl,
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api<SeoIntegrations>("/api/admin/seo/integrations", { method: "PUT", json: form });
      onSaved({ ...google, settings: saved });
      setMessage({ tone: "ok", text: "تنظیمات ذخیره شد. برای دریافت داده، وضعیت اتصال را تازه‌سازی کنید." });
    } catch (e) {
      setMessage({ tone: "err", text: e instanceof Error ? e.message : "ذخیره ناموفق بود." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card-surface rounded-3xl p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-black"><Plug className="size-5 text-gold" /> اتصال به ابزارهای گوگل</h2>
      <p className="mt-1 max-w-3xl text-xs leading-6 text-muted">
        شناسه‌ها در همین‌جا ذخیره می‌شوند؛ کلید خصوصی و API key فقط باید در متغیرهای محیطی سرور باشند و هرگز به مرورگر فرستاده نمی‌شوند.
        تا زمانی که دسترسی معتبر وجود نداشته باشد، هیچ داده‌ای نمایش داده نمی‌شود.
      </p>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <CredentialRow ok={google.credentials.serviceAccount} label="کلید حساب سرویس (GOOGLE_SERVICE_ACCOUNT_JSON)" />
        <CredentialRow ok={google.credentials.pageSpeedKey} label="کلید PageSpeed (PAGESPEED_API_KEY)" />
      </div>

      {!google.gsc.connected && (
        <ol className="mt-4 list-decimal space-y-1.5 rounded-2xl bg-white/4 p-4 ps-8 text-[11px] leading-6 text-muted">
          {google.setupSteps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      )}

      <form onSubmit={save} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="آدرس سایت در Search Console" hint="نمونه: https://example.com/ یا sc-domain:example.com">
          <Input dir="ltr" value={form.gscSiteUrl} onChange={(e) => setForm({ ...form, gscSiteUrl: e.target.value })} placeholder="https://example.com/" />
        </Field>
        <Field label="شناسه‌ی Property در GA4" hint="عدد Property ID (نه Measurement ID)">
          <Input dir="ltr" value={form.ga4PropertyId} onChange={(e) => setForm({ ...form, ga4PropertyId: e.target.value })} placeholder="123456789" />
        </Field>
        <Field label="Measurement ID گوگل آنالیتیکس" hint="برای بارگذاری اسکریپت GA4 در سایت (اختیاری)">
          <Input dir="ltr" value={form.ga4MeasurementId} onChange={(e) => setForm({ ...form, ga4MeasurementId: e.target.value })} placeholder="G-XXXXXXX" />
        </Field>
        <Field label="آدرس بررسی PageSpeed" hint="پیش‌فرض: آدرس اصلی سایت">
          <Input dir="ltr" value={form.pageSpeedUrl} onChange={(e) => setForm({ ...form, pageSpeedUrl: e.target.value })} placeholder="https://example.com/" />
        </Field>
        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
          {message ? <p className={cn("text-xs", message.tone === "ok" ? "text-mint" : "text-rose")}>{message.text}</p> : <span className="text-[11px] text-faint"><Globe2 className="inline size-3.5" /> داده‌ی نمایش‌داده‌شده فقط از APIهای واقعی گوگل می‌آید.</span>}
          <Button type="submit" loading={saving}><Save className="size-4" /> ذخیره‌ی تنظیمات اتصال</Button>
        </div>
      </form>
    </section>
  );
}

function CredentialRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface/60 px-3 py-2 text-[11px]">
      {ok ? <CheckCircle2 className="size-4 text-mint" /> : <XCircle className="size-4 text-rose" />}
      <span className="min-w-0 flex-1 truncate text-muted" dir="ltr">{label}</span>
      <span className={cn("shrink-0 font-semibold", ok ? "text-mint" : "text-rose")}>{ok ? "تنظیم شده" : "تنظیم نشده"}</span>
    </div>
  );
}

export function SeoStatusSpinner() {
  return <div className="grid place-items-center py-24"><Spinner className="size-8" /></div>;
}

export function SeoTabLoading() {
  return <Loader2 className="size-5 animate-spin" />;
}
