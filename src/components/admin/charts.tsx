"use client";

import { useId, useMemo, useState } from "react";
import { cn, toFa } from "@/lib/format";

export const CHART_COLORS = ["#f6bd4f", "#5d7bff", "#34d6b0", "#ff5d73", "#97a3ba", "#c084fc"];

export interface ChartSeries {
  key: string;
  label: string;
  color?: string;
}

export interface ChartPoint {
  label: string;
  /** برچسب کامل‌تر برای tooltip */
  title?: string;
  values: Record<string, number>;
}

const WIDTH = 720;

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = pow / 2;
  return Math.ceil((value * 1.15) / step) * step;
}

function Legend({ series }: { series: ChartSeries[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
      {series.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: s.color ?? CHART_COLORS[i % CHART_COLORS.length] }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** نمودار خطی/سطحی برای روند روزانه */
export function TrendChart({ points, series, height = 220 }: { points: ChartPoint[]; series: ChartSeries[]; height?: number }) {
  const gradientId = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);

  const pad = { top: 16, right: 14, bottom: 28, left: 44 };
  const innerW = WIDTH - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const max = niceMax(Math.max(...points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0)), 0));
  const xAt = (i: number) => pad.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const yAt = (v: number) => pad.top + innerH - (v / max) * innerH;
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));

  const paths = series.map((s) => {
    const coords = points.map((p, i) => `${xAt(i)},${yAt(p.values[s.key] ?? 0)}`);
    return {
      line: coords.length ? `M ${coords.join(" L ")}` : "",
      area: coords.length
        ? `M ${xAt(0)},${pad.top + innerH} L ${coords.join(" L ")} L ${xAt(points.length - 1)},${pad.top + innerH} Z`
        : "",
    };
  });

  if (points.length === 0) return <EmptyChart height={height} />;
  const active = hover !== null ? points[hover] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend series={series} />
        {active && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-3/70 px-2.5 py-1 text-xs">
            <span className="text-muted">{active.title ?? active.label}</span>
            {series.map((s, i) => (
              <span key={s.key} className="font-bold" style={{ color: s.color ?? CHART_COLORS[i % CHART_COLORS.length] }}>
                {toFa(active.values[s.key] ?? 0)} <span className="font-normal text-muted">{s.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${WIDTH} ${height}`} className="h-auto w-full" role="img" aria-label="نمودار روند">
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`${gradientId}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color ?? CHART_COLORS[i % CHART_COLORS.length]} stopOpacity="0.32" />
                <stop offset="100%" stopColor={s.color ?? CHART_COLORS[i % CHART_COLORS.length]} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>

          {[0, 1, 2, 3].map((i) => {
            const y = pad.top + (i / 3) * innerH;
            const value = max - (i / 3) * max;
            return (
              <g key={i}>
                <line x1={pad.left} x2={WIDTH - pad.right} y1={y} y2={y} stroke="rgb(255 255 255 / .07)" strokeDasharray="3 5" />
                <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66728a">
                  {toFa(Math.round(value))}
                </text>
              </g>
            );
          })}

          {series.map((s, i) => (
            <path key={`area-${s.key}`} d={paths[i].area} fill={`url(#${gradientId}-${i})`} />
          ))}
          {series.map((s, i) => (
            <path
              key={`line-${s.key}`}
              d={paths[i].line}
              fill="none"
              stroke={s.color ?? CHART_COLORS[i % CHART_COLORS.length]}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {points.map((p, i) =>
            i % labelEvery === 0 || i === points.length - 1 ? (
              <text key={`x-${i}`} x={xAt(i)} y={height - 8} textAnchor="middle" fontSize="10" fill="#66728a">
                {p.label}
              </text>
            ) : null,
          )}

          {hover !== null && (
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={pad.top + innerH} stroke="rgb(246 189 79 / .45)" strokeWidth="1" />
          )}
          {points.map((p, i) =>
            series.map((s, si) => (
              <circle
                key={`${p.label}-${s.key}`}
                cx={xAt(i)}
                cy={yAt(p.values[s.key] ?? 0)}
                r={hover === i ? 4 : 2.4}
                fill={s.color ?? CHART_COLORS[si % CHART_COLORS.length]}
                opacity={hover === null || hover === i ? 1 : 0.55}
              />
            )),
          )}

          {points.map((p, i) => {
            const w = points.length > 1 ? innerW / (points.length - 1) : innerW;
            return (
              <rect
                key={`hit-${i}`}
                x={xAt(i) - w / 2}
                y={pad.top}
                width={w}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onTouchStart={() => setHover(i)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** نمودار ستونی گروهی (مقایسه‌ی دو یا چند سری) */
export function BarsChart({ points, series, height = 220 }: { points: ChartPoint[]; series: ChartSeries[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 16, right: 14, bottom: 28, left: 44 };
  const innerW = WIDTH - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(...points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0)), 0));
  const slot = points.length ? innerW / points.length : innerW;
  const barW = Math.max(3, Math.min(16, (slot * 0.62) / series.length));
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  if (points.length === 0) return <EmptyChart height={height} />;
  const active = hover !== null ? points[hover] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend series={series} />
        {active && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface-3/70 px-2.5 py-1 text-xs">
            <span className="text-muted">{active.title ?? active.label}</span>
            {series.map((s, i) => (
              <span key={s.key} className="font-bold" style={{ color: s.color ?? CHART_COLORS[i % CHART_COLORS.length] }}>
                {toFa(active.values[s.key] ?? 0)} <span className="font-normal text-muted">{s.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} className="h-auto w-full" role="img" aria-label="نمودار ستونی">
        {[0, 1, 2, 3].map((i) => {
          const y = pad.top + (i / 3) * innerH;
          return (
            <g key={i}>
              <line x1={pad.left} x2={WIDTH - pad.right} y1={y} y2={y} stroke="rgb(255 255 255 / .07)" strokeDasharray="3 5" />
              <text x={pad.left - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#66728a">
                {toFa(Math.round(max - (i / 3) * max))}
              </text>
            </g>
          );
        })}
        {points.map((p, i) => {
          const groupW = barW * series.length + (series.length - 1) * 2;
          const startX = pad.left + slot * i + (slot - groupW) / 2;
          return (
            <g key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.left + slot * i} y={pad.top} width={slot} height={innerH} fill={hover === i ? "rgb(255 255 255 / .035)" : "transparent"} />
              {series.map((s, si) => {
                const value = p.values[s.key] ?? 0;
                const h = Math.max(value > 0 ? 2 : 0, (value / max) * innerH);
                return (
                  <rect
                    key={s.key}
                    x={startX + si * (barW + 2)}
                    y={pad.top + innerH - h}
                    width={barW}
                    height={h}
                    rx={Math.min(3, barW / 2)}
                    fill={s.color ?? CHART_COLORS[si % CHART_COLORS.length]}
                    opacity={hover === null || hover === i ? 0.95 : 0.45}
                  />
                );
              })}
              {(i % labelEvery === 0 || i === points.length - 1) && (
                <text x={pad.left + slot * i + slot / 2} y={height - 8} textAnchor="middle" fontSize="10" fill="#66728a">
                  {p.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** نمودار حلقه‌ای برای سهم منابع و دستگاه‌ها */
export function DonutChart({ rows, size = 168 }: { rows: { label: string; value: number }[]; size?: number }) {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const radius = 60;
  const stroke = 18;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    let offset = 0;
    return rows.map((row, i) => {
      const fraction = total > 0 ? row.value / total : 0;
      const length = fraction * circumference;
      const segment = { ...row, color: CHART_COLORS[i % CHART_COLORS.length], dash: `${length} ${circumference - length}`, offset };
      offset += length;
      return segment;
    });
  }, [rows, total, circumference]);

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 160 160" className="size-full -rotate-90" role="img" aria-label="نمودار سهم">
          <circle cx="80" cy="80" r={radius} fill="none" stroke="rgb(255 255 255 / .06)" strokeWidth={stroke} />
          {segments.map((s) => (
            <circle
              key={s.label}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={s.color}
              strokeWidth={stroke}
              strokeDasharray={s.dash}
              strokeDashoffset={-s.offset}
              strokeLinecap="butt"
            >
              <title>{`${s.label}: ${toFa(s.value)}`}</title>
            </circle>
          ))}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-lg font-black">{toFa(total)}</p>
            <p className="text-[10px] text-faint">کاربر</p>
          </div>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {rows.length === 0 && <li className="text-xs text-muted">داده‌ای ثبت نشده است.</li>}
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2 text-xs">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate text-muted">{s.label}</span>
            <span className="font-bold">{toFa(s.value)}</span>
            <span className="w-10 text-end text-faint">{total > 0 ? toFa(Math.round((s.value / total) * 100)) : 0}٪</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** ردیف‌های درصدی افقی برای منابع/مرورگرها/سیستم‌عامل */
export function ShareBars({ rows, tone = "gold" }: { rows: { label: string; value: number }[]; tone?: "gold" | "sky" | "mint" | "rose" }) {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const color = tone === "sky" ? "#5d7bff" : tone === "mint" ? "#34d6b0" : tone === "rose" ? "#ff5d73" : "#f6bd4f";
  if (rows.length === 0) return <p className="py-6 text-center text-xs text-muted">داده‌ای برای نمایش نیست.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((row) => {
        const share = total > 0 ? (row.value / total) * 100 : 0;
        return (
          <li key={row.label} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-muted">{row.label}</span>
              <span className="shrink-0 font-bold">{toFa(row.value)} <span className="font-normal text-faint">({toFa(Math.round(share))}٪)</span></span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/6">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(share, 1)}%`, background: color }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** نوار امتیاز (برای امتیاز سئو و کارایی) */
export function ScoreRing({ score, label, size = 132 }: { score: number; label: string; size?: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const color = clamped >= 80 ? "#34d6b0" : clamped >= 55 ? "#f6bd4f" : "#ff5d73";
  const circumference = 2 * Math.PI * 52;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 128 128" className="size-full -rotate-90">
          <circle cx="64" cy="64" r="52" fill="none" stroke="rgb(255 255 255 / .07)" strokeWidth="10" />
          <circle
            cx="64"
            cy="64"
            r="52"
            fill="none"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${(clamped / 100) * circumference} ${circumference}`}
            className="transition-all duration-700"
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <p className="text-2xl font-black" style={{ color }}>{toFa(Math.round(clamped))}</p>
        </div>
      </div>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function EmptyChart({ height }: { height: number }) {
  return (
    <div className={cn("grid w-full place-items-center rounded-2xl border border-dashed border-line-strong text-sm text-muted")} style={{ height }}>
      هنوز داده‌ای برای نمایش در این بازه ثبت نشده است.
    </div>
  );
}
