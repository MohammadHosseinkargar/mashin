"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowUpRight, CalendarDays, Clock, Eye, LayoutList, MousePointerClick,
  RefreshCw, Users, UserPlus, Repeat, Radio,
} from "lucide-react";
import { api } from "@/lib/client-api";
import { addDays, percentChange, RANGE_LABEL, tehranDay, type RangePreset } from "@/lib/analytics";
import { cn, formatDateTime, toFa } from "@/lib/format";
import type { AnalyticsAggregate, AnalyticsRealtime } from "@/lib/types";
import { BarsChart, DonutChart, ShareBars, TrendChart } from "./charts";
import { EmptyState, Spinner, Switch } from "@/components/ui";

interface RangeInfo {
  preset: RangePreset;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  days: number;
}

type SummaryResponse = AnalyticsAggregate & { range: RangeInfo };
type SortKey = "pageViews" | "visitors" | "share";

const PRESETS: RangePreset[] = ["today", "yesterday", "7d", "30d", "month", "last_month", "custom"];

function dayLabel(iso: string, long = false): string {
  if (!iso) return "—";
  const date = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("fa-IR", long
    ? { year: "numeric", month: "long", day: "numeric" }
    : { month: "2-digit", day: "2-digit" }).format(date);
}

function formatCtr(value: number): string {
  return `${new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 }).format(value * 100)}٪`;
}

export function AnalyticsOverview() {
  const [preset, setPreset] = useState<RangePreset>("7d");
  const [customFrom, setCustomFrom] = useState(addDays(tehranDay(), -13));
  const [customTo, setCustomTo] = useState(tehranDay());
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtime, setRealtime] = useState<AnalyticsRealtime | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "pageViews", dir: "desc" });
  const alive = useRef(true);

  const query = preset === "custom" ? `?range=custom&from=${customFrom}&to=${customTo}` : `?range=${preset}`;

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<SummaryResponse>(`/api/admin/analytics${query}`);
      if (alive.current) { setSummary(data); setError(null); }
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "دریافت آمار ناموفق بود.");
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [query]);

  const loadRealtime = useCallback(async () => {
    try {
      const data = await api<AnalyticsRealtime>("/api/admin/analytics/realtime");
      if (alive.current) setRealtime(data);
    } catch {
      // به‌روزرسانی خودکار نباید خطا نشان دهد؛ فقط دفعه‌ی بعد دوباره تلاش می‌شود
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void loadSummary();
    return () => { alive.current = false; };
  }, [loadSummary]);

  useEffect(() => {
    void loadRealtime();
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadRealtime();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadRealtime]);

  const totals = summary?.totals;
  const previous = summary?.previous;

  const dailyPoints = useMemo(
    () =>
      (summary?.daily ?? []).map((d) => ({
        label: dayLabel(d.date),
        title: dayLabel(d.date, true),
        values: { visitors: d.visitors, pageViews: d.pageViews, sessions: d.sessions },
      })),
    [summary],
  );

  const userPoints = useMemo(
    () =>
      (summary?.daily ?? []).map((d) => ({
        label: dayLabel(d.date),
        title: dayLabel(d.date, true),
        values: { newUsers: d.newUsers, returningUsers: d.returningUsers },
      })),
    [summary],
  );

  const sourceLabel = (key: string) =>
    ({ organic: "جستجوی گوگل (ارگانیک)", direct: "ورود مستقیم", social: "شبکه‌های اجتماعی", referral: "سایت‌های ارجاع‌دهنده", paid: "تبلیغات (Paid)", other: "سایر" })[key] ?? key;
  const deviceLabel = (key: string) => ({ mobile: "موبایل", desktop: "دسکتاپ", tablet: "تبلت" })[key] ?? key;

  const totalPageViews = summary?.topPages.reduce((sum, p) => sum + p.pageViews, 0) ?? 0;
  const pageRows = useMemo(() => {
    const rows = (summary?.topPages ?? []).map((p) => ({
      ...p,
      share: totalPageViews > 0 ? (p.pageViews / totalPageViews) * 100 : 0,
    }));
    return [...rows].sort((a, b) => (sort.dir === "desc" ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]));
  }, [summary, sort, totalPageViews]);

  const hasData = Boolean(totals && totals.pageViews > 0);

  const kpis = [
    { label: "بازدیدکنندگان", value: totals?.visitors ?? 0, previous: previous?.visitors ?? 0, icon: Users, tone: "text-[#9db0ff] bg-sky/12" },
    { label: "بازدید صفحات", value: totals?.pageViews ?? 0, previous: previous?.pageViews ?? 0, icon: Eye, tone: "text-gold bg-gold/12" },
    { label: "جلسات", value: totals?.sessions ?? 0, previous: previous?.sessions ?? 0, icon: MousePointerClick, tone: "text-mint bg-mint/12" },
    { label: "کاربران جدید", value: totals?.newUsers ?? 0, previous: previous?.newUsers ?? 0, icon: UserPlus, tone: "text-rose bg-rose/12" },
    { label: "کاربران بازگشتی", value: totals?.returningUsers ?? 0, previous: previous?.returningUsers ?? 0, icon: Repeat, tone: "text-[#c084fc] bg-[#c084fc]/12" },
  ];

  return (
    <div className="space-y-6">
      {/* ---------- کاربران آنلاین ---------- */}
      <section className="relative overflow-hidden rounded-[1.75rem] border border-gold/25 bg-gradient-to-bl from-gold/12 via-surface-2 to-surface p-5 sm:p-7">
        <div className="pointer-events-none absolute -start-16 -top-16 size-56 rounded-full bg-gold/15 blur-[70px]" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm text-muted">
              <Radio className="size-4 animate-pulse text-mint" /> کاربران آنلاین
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-4xl font-black gradient-text sm:text-5xl">{toFa(realtime?.active5 ?? 0)}</p>
                <p className="mt-1 text-xs text-muted">فعال در ۵ دقیقه‌ی اخیر</p>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 pb-1">
                <LiveStat icon={<Clock className="size-4" />} label="۳۰ دقیقه‌ی اخیر" value={realtime?.active30 ?? 0} />
                <LiveStat icon={<Eye className="size-4" />} label="بازدید صفحه (۵ دقیقه)" value={realtime?.pageViews5 ?? 0} />
                <LiveStat icon={<Activity className="size-4" />} label="بازدید صفحه (۳۰ دقیقه)" value={realtime?.pageViews30 ?? 0} />
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-3">
            <div className="flex items-center gap-3 rounded-xl border border-line bg-surface/60 px-3 py-2">
              <span className="text-xs text-muted">به‌روزرسانی خودکار</span>
              <Switch checked={autoRefresh} onChange={setAutoRefresh} label="به‌روزرسانی خودکار آمار آنلاین" />
            </div>
            <button onClick={() => void loadRealtime()} className="flex items-center gap-1.5 text-xs text-gold hover:underline">
              <RefreshCw className="size-3.5" /> به‌روزرسانی دستی
            </button>
            <p className="text-[10px] text-faint">آخرین بروزرسانی: {realtime ? formatDateTime(realtime.updatedAt) : "—"}</p>
          </div>
        </div>

        {realtime && realtime.livePages.length > 0 && (
          <div className="relative mt-5 flex flex-wrap gap-2 border-t border-line/60 pt-4">
            {realtime.livePages.map((page) => (
              <span key={page.path} className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs" dir="ltr">
                <span className="size-1.5 rounded-full bg-mint" />
                <span className="max-w-[220px] truncate text-muted">{page.path}</span>
                <span className="font-bold text-ink">{toFa(page.viewers)}</span>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* ---------- بازه زمانی ---------- */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => setPreset(p)}
              className={cn(
                "rounded-xl border px-3.5 py-2 text-xs font-medium transition",
                preset === p ? "border-gold/40 bg-gold/12 text-gold" : "border-line text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {RANGE_LABEL[p]}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-muted">
              از
              <input type="date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-ink" />
            </label>
            <label className="flex items-center gap-1.5 text-muted">
              تا
              <input type="date" value={customTo} min={customFrom} max={tehranDay()} onChange={(e) => setCustomTo(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-ink" />
            </label>
          </div>
        )}
        {summary && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <CalendarDays className="size-4" />
            {dayLabel(summary.range.from, true)} تا {dayLabel(summary.range.to, true)}
          </p>
        )}
      </div>

      {error && <p className="rounded-xl border border-rose/30 bg-rose/10 p-4 text-sm text-rose">{error}</p>}

      {loading && !summary ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-28 rounded-3xl" />)}
        </div>
      ) : !hasData ? (
        <EmptyState
          icon={<Activity className="size-8" />}
          title="هنوز آماری برای این بازه ثبت نشده است"
          text="آمار از لحظه‌ی فعال بودن این قابلیت ثبت می‌شود. بازدید صفحه‌های سایت را باز کنید تا داده‌ی واقعی همین‌جا نمایش داده شود."
        />
      ) : (
        <>
          {/* ---------- کارت‌های آماری ---------- */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {kpis.map((k) => (
              <KpiCard key={k.label} {...k} />
            ))}
          </div>

          {/* ---------- نمودار روند ---------- */}
          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-black">روند بازدید روزانه</h2>
                <span className="text-xs text-faint">بازدیدکننده، بازدید صفحه و جلسه</span>
              </div>
              <TrendChart
                points={dailyPoints}
                series={[
                  { key: "visitors", label: "بازدیدکننده", color: "#f6bd4f" },
                  { key: "pageViews", label: "بازدید صفحه", color: "#5d7bff" },
                  { key: "sessions", label: "جلسه", color: "#34d6b0" },
                ]}
              />
            </section>
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 font-black">کاربران جدید و بازگشتی</h2>
              <BarsChart
                points={userPoints}
                series={[
                  { key: "newUsers", label: "جدید", color: "#34d6b0" },
                  { key: "returningUsers", label: "بازگشتی", color: "#f6bd4f" },
                ]}
              />
            </section>
          </div>

          {/* ---------- منابع، دستگاه، مرورگر ---------- */}
          <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 font-black">منابع ورود کاربران</h2>
              <DonutChart rows={summary!.sources.map((s) => ({ label: sourceLabel(s.key), value: s.value }))} />
            </section>
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 font-black">بازدید بر اساس دستگاه</h2>
              <DonutChart rows={summary!.devices.map((d) => ({ label: deviceLabel(d.key), value: d.value }))} />
              <div className="mt-5 border-t border-line pt-4">
                <h3 className="mb-3 text-sm font-bold text-muted">مرورگرهای پرکاربرد</h3>
                <ShareBars tone="sky" rows={summary!.browsers.slice(0, 5).map((b) => ({ label: b.key, value: b.value }))} />
              </div>
            </section>
            <section className="card-surface rounded-3xl p-5 sm:p-6">
              <h2 className="mb-4 font-black">سیستم‌عامل‌ها</h2>
              <ShareBars tone="mint" rows={summary!.operatingSystems.slice(0, 6).map((o) => ({ label: o.key, value: o.value }))} />
              <div className="mt-5 rounded-2xl bg-white/4 p-3 text-[11px] leading-6 text-muted">
                بازدید ربات‌ها و مدیر سایت از آمار جدا شده است:
                <div className="mt-1 flex gap-4 text-ink">
                  <span>ربات: {toFa(summary!.excluded.bots)}</span>
                  <span>مدیر: {toFa(summary!.excluded.admins)}</span>
                </div>
              </div>
            </section>
          </div>

          {/* ---------- صفحات پربازدید ---------- */}
          <section className="card-surface overflow-hidden rounded-3xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5 sm:p-6">
              <h2 className="flex items-center gap-2 font-black"><LayoutList className="size-5 text-gold" /> پربازدیدترین صفحات سایت</h2>
              <span className="text-xs text-faint">{toFa(pageRows.length)} صفحه</span>
            </div>
            {pageRows.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted">در این بازه صفحه‌ای ثبت نشده است.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-xs text-faint">
                      <th className="p-3 text-start font-medium">عنوان صفحه</th>
                      <th className="p-3 text-start font-medium">آدرس</th>
                      <SortableTh label="بازدید" active={sort.key === "pageViews"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "pageViews", dir: s.key === "pageViews" && s.dir === "desc" ? "asc" : "desc" }))} />
                      <SortableTh label="کاربران" active={sort.key === "visitors"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "visitors", dir: s.key === "visitors" && s.dir === "desc" ? "asc" : "desc" }))} />
                      <SortableTh label="سهم" active={sort.key === "share"} dir={sort.dir} onClick={() => setSort((s) => ({ key: "share", dir: s.key === "share" && s.dir === "desc" ? "asc" : "desc" }))} />
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row) => (
                      <tr key={row.path} className="border-t border-line/60 hover:bg-white/3">
                        <td className="max-w-[280px] p-3"><span className="block truncate font-medium" dir="auto">{row.title || row.path}</span></td>
                        <td className="max-w-[220px] p-3"><span className="block truncate text-xs text-muted" dir="ltr">{row.path}</span></td>
                        <td className="p-3 font-bold">{toFa(row.pageViews)}</td>
                        <td className="p-3">{toFa(row.visitors)}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/8">
                              <div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(row.share, 2)}%` }} />
                            </div>
                            <span className="text-xs text-muted">{toFa(Math.round(row.share))}٪</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="text-[11px] leading-6 text-faint">
            آمار این داشبورد از بازدیدهای واقعی همین سایت خوانده می‌شود؛ بازدید ربات‌ها و مدیر سایت جدا شده و بازدیدهای پراکنده/تکراری ثبت نمی‌شوند.
            مقایسه‌ها با بازه‌ی قبلی هم‌طول ({summary ? `${toFa(summary.range.days)} روز پیش از آن` : "—"}) انجام شده است.
          </p>
        </>
      )}
    </div>
  );
}

function LiveStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid size-9 place-items-center rounded-xl bg-white/6 text-muted">{icon}</span>
      <div>
        <p className="text-lg font-black leading-tight">{toFa(value)}</p>
        <p className="text-[10px] text-muted">{label}</p>
      </div>
    </div>
  );
}

function KpiCard({ label, value, previous, icon: Icon, tone }: { label: string; value: number; previous: number; icon: typeof Users; tone: string }) {
  const change = percentChange(value, previous);
  const up = (change ?? 0) >= 0;
  return (
    <div className="card-surface rounded-3xl p-5">
      <div className="flex items-center justify-between">
        <span className={cn("grid size-11 place-items-center rounded-2xl", tone)}><Icon className="size-5" /></span>
        {change === null ? (
          <span className="text-[10px] text-faint">بدون داده‌ی قبلی</span>
        ) : (
          <span className={cn("inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold", up ? "bg-mint/12 text-mint" : "bg-rose/12 text-rose")}>
            {up ? <ArrowUpRight className="size-3" /> : <ArrowDownLeft className="size-3" />}
            {toFa(Math.abs(Math.round(change)))}٪
          </span>
        )}
      </div>
      <p className="mt-3 text-2xl font-black">{toFa(value)}</p>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-[10px] text-faint">بازه‌ی قبل: {toFa(previous)}</p>
    </div>
  );
}

function SortableTh({ label, active, dir, onClick }: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void }) {
  return (
    <th className="p-3 text-start font-medium">
      <button onClick={onClick} className={cn("inline-flex items-center gap-1 transition", active ? "text-gold" : "hover:text-ink")}>
        {label}
        {active && <span className="text-[9px]">{dir === "desc" ? "▼" : "▲"}</span>}
      </button>
    </th>
  );
}

export function AnalyticsSpinner() {
  return <div className="grid place-items-center py-24"><Spinner className="size-8" /></div>;
}
