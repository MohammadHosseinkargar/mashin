"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Globe, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin-shell";
import { Button, EmptyState, Input, Spinner } from "@/components/ui";
import { toFa } from "@/lib/format";

const PAGE_LIMIT = 250;
const DISPLAY_PAGE_SIZE = 50;
const POLL_MS = 5000;

type RemoteCar = {
  id?: string | number;
  title?: string;
  brand?: string;
  make?: string;
  model?: string;
  year?: number;
  modelYear?: number;
  price?: number;
  priceAed?: number;
  currency?: string;
  image?: string;
  images?: string[];
  phone?: string;
  phoneNormalized?: string;
  map_url?: string;
  mapUrl?: string;
  sold?: boolean;
  status?: string;
  location?: string;
  place?: string;
  address?: string;
  url?: string;
  updatedAt?: string;
  [key: string]: unknown;
};

function carId(c: RemoteCar): string {
  if (c.id !== undefined && c.id !== null) return String(c.id);
  if (c.url) return String(c.url);
  return JSON.stringify(c).slice(0, 80);
}

function carLabel(c: RemoteCar): string {
  const brand = c.brand || c.make || "";
  const model = c.model || "";
  const year = c.year || c.modelYear || "";
  const t = `${brand} ${model} ${year}`.trim();
  return t || c.title || String(c.id ?? "");
}

function carImage(c: RemoteCar): string | undefined {
  if (c.image) return c.image;
  if (Array.isArray(c.images) && c.images.length) return c.images[0];
  return undefined;
}

function carPrice(c: RemoteCar): string {
  const p = c.price ?? c.priceAed;
  if (p === undefined || p === null) return "—";
  return `${Number(p).toLocaleString("en-US")} ${c.currency || ""}`.trim();
}

export default function RemoteCarsPage() {
  const [cars, setCars] = useState<RemoteCar[]>([]);
  const etagRef = useRef("");
  const carsRef = useRef<RemoteCar[]>([]);
  useEffect(() => { carsRef.current = cars; }, [cars]);

  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [added, setAdded] = useState(0);
  const [removed, setRemoved] = useState(0);
  const [polling, setPolling] = useState(true);
  const [autoImport, setAutoImport] = useState(true);
  const autoImportRef = useRef(autoImport);
  useEffect(() => { autoImportRef.current = autoImport; }, [autoImport]);
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<{ created: number; updated: number; unchanged: number; removed: number; hiddenForeign: number; total: number; dryRun: boolean } | null>(null);
  const importedOnceRef = useRef(false);
  const [health, setHealth] = useState<{ ok?: boolean; cars?: number; updatedAt?: string; authRequired?: boolean; service?: string } | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState(0);
  const runningRef = useRef(false);

  const withTimeout = (s?: AbortSignal, ms = 40000) => (s ? AbortSignal.any([s, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

  const fetchAll = useCallback(async (signal?: AbortSignal, onPage?: (cars: RemoteCar[]) => void): Promise<{ cars: RemoteCar[]; etag: string }> => {
    const sig = withTimeout(signal);
    // probe etag
    const probeRes = await fetch("/api/admin/remote-cars?limit=1&offset=0", { cache: "no-store", signal: sig });
    if (!probeRes.ok) {
      let detail = "";
      try { const j = await probeRes.json(); detail = j?.error || ""; } catch {}
      throw new Error(detail || "خطا در دریافت از API ماشین‌ها");
    }
    const probeEtag = probeRes.headers.get("etag") || "";
    const all: RemoteCar[] = [];
    let offset = 0;
    while (true) {
      const res = await fetch(`/api/admin/remote-cars?limit=${PAGE_LIMIT}&offset=${offset}`, { cache: "no-store", signal: withTimeout(signal) });
      if (!res.ok) {
        let detail = "";
        try { const j = await res.json(); detail = j?.error || ""; } catch {}
        throw new Error(detail || "خطا در دریافت از API ماشین‌ها");
      }
      const json = await res.json();
      const items = (json?.cars ?? []) as RemoteCar[];
      all.push(...items);
      onPage?.(all.slice());
      const returned = Number(json?.returned);
      const returnedCount = Number.isFinite(returned) ? returned : items.length;
      if (returnedCount < PAGE_LIMIT || items.length === 0) break;
      offset += PAGE_LIMIT;
      if (offset > 10_000_000) break;
    }
    return { cars: all, etag: probeEtag };
  }, []);

  const runImport = useCallback(async (dryRun = false) => {
    setImportBusy(true);
    try {
      const res = await fetch("/api/admin/remote-cars/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "واردسازی انجام نشد");
      const r = (json?.data ?? {}) as { created: number; updated: number; unchanged: number; removed: number; hiddenForeign: number; total: number; dryRun: boolean };
      setImportResult(r);
      toast.success(
        `واردسازی: ${r.created} جدید، ${r.updated} به‌روزرسانی، ${r.unchanged} بدون تغییر، ${r.removed ?? 0} ناموجود شد (کل ${r.total}).`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "واردسازی ناموفق بود.");
    } finally {
      setImportBusy(false);
    }
  }, []);

  const fetchHealth = useCallback(async (signal?: AbortSignal) => {
    const sig = withTimeout(signal, 12000);
    try {
      const res = await fetch("/api/admin/remote-cars/health", { cache: "no-store", signal: sig });
      if (res.ok) setHealth(await res.json());
    } catch {}
    try {
      const res = await fetch("/api/admin/remote-cars/count", { cache: "no-store", signal: withTimeout(signal, 12000) });
      if (res.ok) {
        const j = await res.json();
        setHealth((h) => ({ ...(h || {}), cars: j?.count ?? h?.cars }));
      }
    } catch {}
  }, []);

  const tick = useCallback(async (signal?: AbortSignal) => {
    const currentEtag = etagRef.current;
    try {
      if (!currentEtag) {
        setStatus("loading");
        setProgress(0);
        const { cars: fresh, etag: newEtag } = await fetchAll(signal, (partial) => {
          setCars(partial);
          setProgress(partial.length);
        });
        setCars(fresh);
        etagRef.current = newEtag;
        setAdded(0);
        setRemoved(0);
        setLastSync(new Date());
        setStatus("ok");
        setError(null);
        await fetchHealth(signal);
        if (autoImportRef.current && !importedOnceRef.current) {
          importedOnceRef.current = true;
          void runImport();
        }
        return;
      }

      const probeRes = await fetch("/api/admin/remote-cars?limit=1&offset=0", {
        cache: "no-store",
        signal: withTimeout(signal),
        headers: { "If-None-Match": currentEtag },
      });
      if (probeRes.status === 304) {
        setLastSync(new Date());
        setStatus("ok");
        setError(null);
        return;
      }
      if (!probeRes.ok) {
        let detail = "";
        try { const j = await probeRes.json(); detail = j?.error || ""; } catch {}
        throw new Error(detail || "خطا در بررسی تغییرات");
      }
      const newEtag = probeRes.headers.get("etag") || currentEtag;

      setStatus("loading");
      const { cars: fresh } = await fetchAll(signal);
      const oldIds = new Set(carsRef.current.map(carId));
      const newIds = new Set(fresh.map(carId));
      const addedCount = fresh.filter((c) => !oldIds.has(carId(c))).length;
      setAdded(addedCount);
      setRemoved(carsRef.current.filter((c) => !newIds.has(carId(c))).length);
      setCars(fresh);
      etagRef.current = newEtag;
      setLastSync(new Date());
      setStatus("ok");
      setError(null);
      await fetchHealth(signal);
      // هر تغییری در فید (نه فقط خودروی تازه) باید وارد شود؛ وگرنه تغییر قیمت یا
      // ناموجودشدن آگهی تا بازکردن دوباره‌ی صفحه در سایت دیده نمی‌شد.
      if (autoImportRef.current) void runImport();
    } catch (e) {
      if (signal?.aborted) return;
      const msg = e instanceof Error ? e.message : "خطا در دریافت";
      const friendly = /abort|timeout/i.test(msg) ? "پاسخی از سرور ماشین‌ها دریافت نشد (timeout)." : msg;
      setError(friendly);
      setStatus("error");
    }
  }, [fetchAll, fetchHealth, runImport]);

  useEffect(() => {
    if (!polling) return;
    const ctrl = new AbortController();
    let cancelled = false;
    const run = async () => {
      if (cancelled || runningRef.current) return;
      runningRef.current = true;
      try { await tick(ctrl.signal); } finally { runningRef.current = false; }
    };
    void run();
    const id = setInterval(() => { void run(); }, POLL_MS);
    return () => { cancelled = true; ctrl.abort(); clearInterval(id); };
  }, [polling, tick]);

  const filtered = cars.filter((c) => {
    const s = query.trim().toLowerCase();
    if (!s) return true;
    return carLabel(c).toLowerCase().includes(s) || String(c.phone || c.phoneNormalized || "").includes(s);
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / DISPLAY_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const view = filtered.slice((currentPage - 1) * DISPLAY_PAGE_SIZE, currentPage * DISPLAY_PAGE_SIZE);

  const manualRefresh = async () => {
    const ctrl = new AbortController();
    await tick(ctrl.signal);
    toast.success("به‌روزرسانی انجام شد.");
  };

  return (
    <>
      <PageHeader
        title="ماشین‌های API (زنده)"
        text={health ? `${toFa(health.cars ?? cars.length)} ماشین در سرور راه دور · ${health.updatedAt ? new Date(health.updatedAt).toLocaleString("fa-IR") : ""}` : "در حال اتصال به سرور راه دور..."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setPolling((p) => !p)}>
              {polling ? "توقف polling" : "شروع polling"}
            </Button>
            <Button onClick={manualRefresh} loading={status === "loading"}>
              <RefreshCw className="size-4" />به‌روزرسانی
            </Button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <span className={`rounded-full px-3 py-1 font-semibold ${status === "ok" ? "bg-mint/15 text-mint" : status === "error" ? "bg-rose/15 text-rose" : "bg-gold/15 text-gold"}`}>
          {status === "ok" ? "متصل" : status === "error" ? "خطا" : "در حال بارگذاری"}
        </span>
        <span className="text-muted">Polling هر {POLL_MS / 1000} ثانیه {polling ? "فعال" : "غیرفعال"}</span>
        {lastSync && <span className="text-faint">آخرین بررسی: {lastSync.toLocaleTimeString("fa-IR")}</span>}
        {status === "loading" && progress > 0 && <span className="text-faint">{toFa(progress)} ماشین دریافت شد…</span>}
        {(added > 0 || removed > 0) && (
          <span className="text-gold">+{toFa(added)} جدید · −{toFa(removed)} حذف‌شده</span>
        )}
        {error && <span className="text-rose">{error}</span>}
        {health?.authRequired === false && <span className="text-rose">authRequired=false</span>}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 text-sm">
        <label className="flex items-center gap-2 text-muted">
          <input type="checkbox" checked={autoImport} onChange={(e) => setAutoImport(e.target.checked)} className="size-4" />
          واردسازی خودکار به «خودروها»
        </label>
        <Button onClick={() => void runImport(false)} loading={importBusy} disabled={importBusy}>
          وارد کردن همه به خودروها
        </Button>
        <Button variant="outline" onClick={() => void runImport(true)} loading={importBusy} disabled={importBusy}>
          آزمایشی
        </Button>
        {importResult && (
          <span className="text-muted">
            آخرین واردسازی: {importResult.created} جدید · {importResult.updated} به‌روزرسانی · {importResult.unchanged} بدون تغییر · {importResult.removed ?? 0} ناموجود شد (کل {importResult.total})
          </span>
        )}
      </div>

      <div className="relative mb-5 max-w-md">
        <Search className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-faint" />
        <Input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="جستجو در ماشین‌ها..." className="ps-12" aria-label="جستجو" />
      </div>

      {status === "loading" && cars.length === 0 && (
        <div className="grid place-items-center py-24 text-center text-sm text-muted">
          <Spinner className="size-8" />
          <p className="mt-3">در حال دریافت از سرور ماشین‌ها… {progress > 0 ? `${toFa(progress)} ماشین` : ""}</p>
        </div>
      )}

      {status === "error" && cars.length === 0 && (
        <p className="rounded-xl bg-rose/10 p-4 text-rose">{error ?? "خطا در اتصال"}</p>
      )}

      {!status.includes("loading") && cars.length === 0 && status !== "loading" && (
        <EmptyState icon={<Globe className="size-8" />} title="ماشینی دریافت نشد" text="اتصال به سرور راه دور را بررسی کنید." />
      )}

      {cars.length > 0 && (
        <>
          <p className="mb-3 text-sm text-muted">نمایش {toFa(view.length)} از {toFa(filtered.length)} ماشین (کل {toFa(cars.length)})</p>
          <div className="space-y-3">
            {view.map((c) => {
              const img = carImage(c);
              return (
                <div key={carId(c)} className="card-surface flex flex-wrap items-center gap-4 rounded-2xl p-4">
                  <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-surface-3">
                    {img ? <img src={img} alt="" className="size-full object-cover" loading="lazy" /> : <div className="grid size-full place-items-center text-xs text-faint">بدون عکس</div>}
                  </div>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate font-bold" dir="auto">{carLabel(c)}</p>
                    <p className="mt-1 text-sm text-muted">{carPrice(c)}{c.phone || c.phoneNormalized ? ` · ${c.phone || c.phoneNormalized}` : ""}</p>
                    {(c.location || c.place || c.address) && <p className="mt-0.5 truncate text-xs text-faint">{c.location || c.place || c.address}</p>}
                  </div>
                  {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="text-xs text-gold hover:underline">لینک</a>}
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>قبلی</Button>
              <span className="px-2 text-muted">صفحه {toFa(currentPage)} از {toFa(totalPages)}</span>
              <Button variant="outline" size="sm" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>بعدی</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
