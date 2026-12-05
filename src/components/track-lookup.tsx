"use client";

import { motion } from "motion/react";
import { AlertCircle, PackageSearch, Search } from "lucide-react";
import { useRef, useState } from "react";
import { Badge, Button, Input } from "@/components/ui";
import { StatusScene } from "@/components/track-scenes";
import { api } from "@/lib/client-api";
import { cn, toEnDigits, TRACK_STATUS_LABEL, TRACK_STATUS_TEXT, TRACK_STATUS_TONE } from "@/lib/format";
import type { PublicTrackedVehicle } from "@/lib/types";

const EASE = [0.22, 1, 0.36, 1] as const;

export function TrackLookup() {
  const [suffix, setSuffix] = useState("");
  const [result, setResult] = useState<PublicTrackedVehicle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{5,7}$/.test(suffix)) {
      setError("لطفاً بین ۵ تا ۷ رقم آخر شماره شاسی را وارد کنید.");
      setResult(null);
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api<PublicTrackedVehicle>(`/api/tracked-vehicles/lookup?suffix=${suffix}`);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "استعلام انجام نشد. دوباره تلاش کنید.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="card-surface rounded-3xl p-5 sm:p-6">
        <label htmlFor="chassis-suffix" className="mb-3 block text-sm font-medium text-muted">
          ۵ تا ۷ رقم آخر شماره شاسی خود را وارد کنید
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-faint" />
            <Input
              id="chassis-suffix"
              ref={inputRef}
              value={suffix}
              onChange={(e) => setSuffix(toEnDigits(e.target.value).replace(/\D/g, "").slice(0, 7))}
              placeholder="1234567"
              inputMode="numeric"
              dir="ltr"
              maxLength={7}
              autoComplete="off"
              aria-describedby="chassis-hint"
              className="ps-12 text-start text-lg tracking-[0.35em]"
            />
          </div>
          <Button type="submit" size="lg" loading={loading} className="sm:w-auto">
            {!loading && <PackageSearch className="size-5" />}
            استعلام خودرو
          </Button>
        </div>
        <p id="chassis-hint" className="mt-3 text-xs leading-6 text-faint">
          اعداد آخر شماره شاسی (VIN) را که بعد از حروف قرار دارند وارد کنید؛ معمولاً ۵ تا ۷ رقم پایانی.
        </p>
      </form>

      {error && (
        <motion.div
          role="alert"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className={cn("mt-5 flex items-start gap-3 rounded-2xl border border-rose/25 bg-rose/10 p-4 text-sm leading-7 text-rose")}
        >
          <AlertCircle className="mt-1 size-5 shrink-0" />
          <span>{error}</span>
        </motion.div>
      )}

      {result && (
        <motion.div
          key={`${result.chassisSuffix}-${result.status}`}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: EASE }}
          className="mt-6"
        >
          <div className="card-surface overflow-hidden rounded-3xl">
            <StatusScene status={result.status} />

            <div className="border-t border-line p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-faint">خودروی شما</p>
                  <h3 className="mt-1 truncate text-xl font-black sm:text-2xl" dir="auto">
                    {result.carName}
                  </h3>
                </div>
                <Badge tone={TRACK_STATUS_TONE[result.status]} className="px-3 py-1.5 text-sm">
                  {TRACK_STATUS_LABEL[result.status]}
                </Badge>
              </div>

              <div className="mt-4 space-y-2">
                <h4 className="text-lg font-black leading-8 text-ink sm:text-xl">
                  {TRACK_STATUS_TEXT[result.status].title}
                </h4>
                <p className="text-[15px] leading-8 text-muted">{TRACK_STATUS_TEXT[result.status].text}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.03] p-4">
                <span className="text-sm text-muted">آخر شاسی</span>
                <span dir="ltr" className="rounded-lg bg-surface-3 px-3 py-1.5 font-mono text-base tracking-[0.3em] text-ink">
                  {result.chassisSuffix}
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
