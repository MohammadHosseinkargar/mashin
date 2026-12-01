"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, Link2, RotateCcw, Save, Search, ShieldOff, Sparkles } from "lucide-react";
import { Button, Field, Input, Spinner, Switch, Textarea } from "@/components/ui";
import { api } from "@/lib/client-api";
import { cn, formatDateTime, toFa } from "@/lib/format";
import type { SeoPageSetting } from "@/lib/types";
import type { ManagedPageDefinition } from "@/lib/seo-defaults";

interface PagesResponse {
  pages: SeoPageSetting[];
  managed: ManagedPageDefinition[];
  suggestions: { path: string; title: string; pageViews: number }[];
}

interface FormState {
  path: string;
  title: string;
  description: string;
  keywords: string;
  ogImage: string;
  canonical: string;
  noindex: boolean;
}

const EMPTY: FormState = { path: "", title: "", description: "", keywords: "", ogImage: "", canonical: "", noindex: false };

const SITE_HOST = (process.env.NEXT_PUBLIC_SITE_URL || "https://example.com").replace(/^https?:\/\//, "").replace(/\/+$/, "");

export function SeoPagesPanel() {
  const [data, setData] = useState<PagesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState("/");
  const [form, setForm] = useState<FormState>({ ...EMPTY, path: "/" });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [customPath, setCustomPath] = useState("");

  useEffect(() => {
    let alive = true;
    api<PagesResponse>("/api/admin/seo/pages")
      .then((res) => {
        if (!alive) return;
        setData(res);
        selectPath(res, "/");
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "دریافت صفحه‌ها ناموفق بود."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectPath(res: PagesResponse, path: string) {
    setSelected(path);
    setMessage(null);
    const override = res.pages.find((p) => p.path === path);
    const defaults = res.managed.find((m) => m.path === path)?.defaults;
    setForm({
      path,
      title: override?.title ?? defaults?.title ?? "",
      description: override?.description ?? defaults?.description ?? "",
      keywords: override?.keywords ?? defaults?.keywords ?? "",
      ogImage: override?.ogImage ?? "",
      canonical: override?.canonical ?? "",
      noindex: override?.noindex ?? false,
    });
  }

  const rows = useMemo(() => {
    if (!data) return [] as { path: string; label: string; overridden: boolean; noindex: boolean; group: string }[];
    const managed = data.managed.map((m) => {
      const override = data.pages.find((p) => p.path === m.path);
      return {
        path: m.path,
        label: m.label,
        overridden: Boolean(override),
        noindex: override?.noindex ?? false,
        group: m.group,
      };
    });
    const extra = data.pages
      .filter((p) => !data.managed.some((m) => m.path === p.path))
      .map((p) => ({ path: p.path, label: p.title || p.path, overridden: true, noindex: p.noindex, group: "سایر" }));
    const seen = new Set<string>();
    return [...managed, ...extra].filter((row) => (seen.has(row.path) ? false : (seen.add(row.path), true)));
  }, [data]);

  const current = data?.pages.find((p) => p.path === selected);
  const defaults = data?.managed.find((m) => m.path === selected)?.defaults;

  async function reload() {
    const res = await api<PagesResponse>("/api/admin/seo/pages");
    setData(res);
    selectPath(res, selected);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await api<SeoPageSetting>("/api/admin/seo/pages", { method: "PUT", json: form });
      await reload();
      setMessage({ tone: "ok", text: "ذخیره شد؛ از همین حالا متادیتای واقعی این صفحه با این مقادیر ساخته می‌شود." });
    } catch (e) {
      setMessage({ tone: "err", text: e instanceof Error ? e.message : "ذخیره ناموفق بود." });
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    setSaving(true);
    setMessage(null);
    try {
      await api(`/api/admin/seo/pages?path=${encodeURIComponent(selected)}`, { method: "DELETE" });
      await reload();
      setMessage({ tone: "ok", text: "بازنویسی حذف شد و مقادیر پیش‌فرض سایت برگشت." });
    } catch (e) {
      setMessage({ tone: "err", text: e instanceof Error ? e.message : "حذف ناموفق بود." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="grid place-items-center py-24"><Spinner className="size-8" /></div>;
  if (error) return <p className="rounded-xl border border-rose/30 bg-rose/10 p-4 text-sm text-rose">{error}</p>;

  const titleLen = form.title.trim().length;
  const descLen = form.description.trim().length;

  return (
    <div className="grid gap-6 xl:grid-cols-[280px_1fr]">
      {/* فهرست صفحه‌ها */}
      <aside className="space-y-4">
        <section className="card-surface rounded-3xl p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-black"><Search className="size-4 text-gold" /> صفحه‌های قابل مدیریت</h2>
          <ul className="space-y-1">
            {rows.map((row) => (
              <li key={row.path}>
                <button
                  onClick={() => selectPath(data!, row.path)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-start text-xs transition",
                    selected === row.path ? "bg-gold/12 text-gold" : "text-muted hover:bg-white/5 hover:text-ink",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{row.label}</span>
                    <span className="block truncate text-[10px] text-faint" dir="ltr">{row.path}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {row.noindex && <ShieldOff className="size-3 text-rose" />}
                    {row.overridden && <span className="size-1.5 rounded-full bg-mint" title="ویرایش‌شده" />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card-surface rounded-3xl p-4">
          <h2 className="mb-2 text-sm font-black">صفحه‌ی دیگر</h2>
          <p className="mb-3 text-[11px] leading-5 text-muted">مسیر صفحه (مثلاً صفحه‌ی یک خودرو) را وارد کنید تا سئوی همان صفحه را ویرایش کنید.</p>
          <Input dir="ltr" value={customPath} onChange={(e) => setCustomPath(e.target.value)} placeholder="/catalog/…" className="h-10 text-xs" />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2 w-full"
            onClick={() => {
              const path = customPath.trim().startsWith("/") ? customPath.trim() : `/${customPath.trim()}`;
              if (!path || path === "/") return;
              selectPath(data!, path.replace(/\/+$/, "") || "/");
            }}
          >
            <Link2 className="size-4" /> بارگذاری صفحه
          </Button>

          {data && data.suggestions.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 flex items-center gap-1 text-[11px] text-faint"><Sparkles className="size-3.5" /> پربازدیدترین صفحه‌های ۳۰ روز اخیر</p>
              <ul className="space-y-1">
                {data.suggestions.slice(0, 6).map((s) => (
                  <li key={s.path}>
                    <button onClick={() => selectPath(data, s.path)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-[10px] text-muted hover:bg-white/5 hover:text-ink">
                      <span className="min-w-0 truncate" dir="ltr">{s.path}</span>
                      <span className="shrink-0 font-bold">{toFa(s.pageViews)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </aside>

      {/* فرم */}
      <div className="space-y-5">
        <form onSubmit={save} className="card-surface rounded-3xl p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-black">مدیریت SEO صفحه</h2>
              <p className="mt-1 text-xs text-muted" dir="ltr">{selected}</p>
            </div>
            <span className={cn("rounded-full border px-2.5 py-1 text-[10px]", current ? "border-mint/30 bg-mint/12 text-mint" : "border-line bg-white/5 text-muted")}>
              {current ? `آخرین ذخیره: ${formatDateTime(current.updatedAt)}` : "مقادیر پیش‌فرض سایت"}
            </span>
          </div>

          {!defaults && !current && (
            <p className="mb-4 rounded-xl border border-gold/25 bg-gold/10 p-3 text-[11px] leading-6 text-gold">
              برای این مسیر مقدار پیش‌فرضی در کد تعریف نشده است؛ اگر خالی بگذارید، متادیتای خودِ صفحه استفاده می‌شود.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="عنوان سئو (Title)" hint="پیشنهاد: ۲۰ تا ۶۵ نویسه — عنوان نهایی با «| گاراژ» کامل می‌شود">
              <Input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={defaults?.title ?? "عنوان صفحه"} />
              <span className={cn("mt-1 block text-[10px]", titleLen > 65 ? "text-gold" : "text-faint")}>{toFa(titleLen)} نویسه</span>
            </Field>
            <Field label="کلمه کلیدی اصلی" hint="با ویرگول جدا کنید؛ فقط برای راهنمای محتوا و متاتگ keywords">
              <Input value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} placeholder={defaults?.keywords ?? "کلمه کلیدی"} />
            </Field>
            <Field label="توضیحات متا (Meta Description)" hint="پیشنهاد: ۷۰ تا ۱۶۵ نویسه" className="sm:col-span-2">
              <Textarea value={form.description} maxLength={300} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={defaults?.description ?? "توضیحات صفحه در نتایج گوگل"} className="min-h-24" />
              <span className={cn("mt-1 block text-[10px]", descLen > 165 ? "text-gold" : "text-faint")}>{toFa(descLen)} نویسه</span>
            </Field>
            <Field label="تصویر Open Graph" hint="آدرس کامل یا مسیر داخلی؛ خالی = تصویر پیش‌فرض سایت">
              <Input dir="ltr" value={form.ogImage} onChange={(e) => setForm({ ...form, ogImage: e.target.value })} placeholder="/og-image.jpg" />
            </Field>
            <Field label="Canonical URL" hint="خالی = آدرس اصلی همین صفحه">
              <Input dir="ltr" value={form.canonical} onChange={(e) => setForm({ ...form, canonical: e.target.value })} placeholder={`https://${SITE_HOST}${selected}`} />
            </Field>
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface/60 p-4 sm:col-span-2">
              <div>
                <p className="text-sm font-bold">وضعیت ایندکس</p>
                <p className="mt-0.5 text-[11px] leading-5 text-muted">
                  {form.noindex ? "noindex: این صفحه از نتایج گوگل حذف و از sitemap بیرون گذاشته می‌شود." : "index: این صفحه اجازه‌ی نمایش در نتایج گوگل و حضور در sitemap دارد."}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className={cn("text-xs font-semibold", form.noindex ? "text-rose" : "text-mint")}>{form.noindex ? "NoIndex" : "Index"}</span>
                <Switch checked={!form.noindex} onChange={(v) => setForm({ ...form, noindex: !v })} label="وضعیت ایندکس صفحه" />
              </div>
            </div>
          </div>

          {message && <p className={cn("mt-4 text-xs leading-6", message.tone === "ok" ? "text-mint" : "text-rose")}>{message.text}</p>}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-[11px] text-faint">پیش‌نمایش زیر تقریبی از نمایش صفحه در نتایج جستجوی گوگل است.</p>
            <div className="flex gap-2">
              {current && (
                <Button type="button" variant="ghost" size="sm" onClick={() => void reset()} disabled={saving}>
                  <RotateCcw className="size-4" /> بازگشت به پیش‌فرض
                </Button>
              )}
              <Button type="submit" loading={saving}><Save className="size-4" /> ذخیره‌ی تغییرات</Button>
            </div>
          </div>
        </form>

        {/* پیش‌نمایش گوگل */}
        <section className="card-surface rounded-3xl p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-black"><Eye className="size-4 text-gold" /> پیش‌نمایش نتایج جستجو</h2>
          <div className="rounded-2xl bg-white p-4 text-start" dir="rtl">
            <div className="flex items-center gap-2 text-[12px] text-[#202124]">
              <span className="grid size-6 place-items-center rounded-full bg-[#f1f3f4] text-[10px] font-bold text-[#5f6368]">گ</span>
              <span className="min-w-0">
                <span className="block truncate font-medium">گاراژ</span>
                <span className="block truncate text-[11px] text-[#5f6368]" dir="ltr">{`https://${SITE_HOST}${selected === "/" ? "" : selected}`}</span>
              </span>
            </div>
            <p className="mt-2 text-[18px] leading-6 text-[#1a0dab]" dir="auto">{(form.title || defaults?.title || "عنوان صفحه") + " | گاراژ"}</p>
            <p className="mt-1 text-[13px] leading-5 text-[#4d5156]" dir="auto">{form.description || defaults?.description || "توضیحات متای صفحه اینجا نمایش داده می‌شود."}</p>
            {form.noindex && <p className="mt-2 inline-block rounded bg-rose/10 px-2 py-0.5 text-[10px] font-bold text-rose">این صفحه noindex است و در گوگل نمایش داده نمی‌شود</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
