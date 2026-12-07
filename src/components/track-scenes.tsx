"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";
import type { TrackStatus } from "@/lib/types";

const EASE = [0.22, 1, 0.36, 1] as const;

/* ------------------------------------------------------------------ */
/* ابزارهای کمکی                                                       */
/* ------------------------------------------------------------------ */

/** موج تیل‌پذیر: مسیر با پریود ثابت تا لوپ بی‌درز باشد */
function wavePath(y: number, amp: number, period: number, width: number) {
  const step = period / 2;
  const start = -period;
  let d = `M ${start} ${y}`;
  let i = 0;
  for (let x = start; x < width + period; x += step, i += 1) {
    const cy = y + (i % 2 === 0 ? -amp * 1.33 : amp * 1.33);
    d += ` Q ${(x + step / 2).toFixed(1)} ${cy.toFixed(1)} ${(x + step).toFixed(1)} ${y}`;
  }
  return d;
}

const WAVE_FAR = wavePath(228, 3, 180, 800);
const WAVE_MID = wavePath(256, 5, 220, 800);
const WAVE_NEAR = wavePath(300, 7, 280, 800);
const WAVE_FRONT = wavePath(352, 10, 340, 800);

/** نقاط مسیر دبی → چابهار روی یک منحنی درجه دو (درصدی، مستقل از عرض صفحه) */
const ROUTE = Array.from({ length: 25 }, (_, i) => {
  const t = i / 24;
  const y = (1 - t) * (1 - t) * 8 + 2 * (1 - t) * t * 36 + t * t * 8;
  return { left: 4 + 92 * t, top: (y / 40) * 100 };
});

const SHIP_HULL =
  "M -158 -6 C -164 -22 -162 -52 -154 -74 L -150 -86 L 106 -86 C 132 -86 150 -70 158 -44 L 164 -18 C 166 -10 163 -6 156 -6 Z";

/* ------------------------------------------------------------------ */
/* خودروی سینمایی (سیلوئت اختصاصی این بخش)                             */
/* ------------------------------------------------------------------ */

const CAR_BODY =
  "M 18 112 L 16 100 C 16 86 24 79 40 76 L 92 67 C 112 44 140 32 174 31 L 236 31 C 268 33 292 45 308 66 L 338 75 C 350 80 353 90 352 100 L 350 112 Z";

function CinemaCar({
  paint,
  headlightsOn,
  reduce,
}: {
  paint: [string, string, string];
  headlightsOn: boolean;
  reduce: boolean | null;
}) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (n: string) => `${n}-${raw}`;
  const [c1, c2, c3] = paint;

  const wheel = (cx: number) => (
    <g transform={`translate(${cx} 100)`}>
      <circle r="26" fill="#04070d" />
      <circle r="26" fill="none" stroke="#0d1522" strokeWidth="2" />
      <circle r="17" fill="#0c1320" stroke="#8b97ad" strokeWidth="1.6" />
      {[0, 72, 144, 216, 288].map((a) => (
        <rect key={a} x="-1.7" y="-15" width="3.4" height="10" rx="1.7" fill="#c6d0e2" transform={`rotate(${a})`} />
      ))}
      <circle r="3.2" fill="#c6d0e2" />
    </g>
  );

  return (
    <g>
      <defs>
        <linearGradient id={u("body")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="0.52" stopColor={c2} />
          <stop offset="1" stopColor={c3} />
        </linearGradient>
        <linearGradient id={u("glass")} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#bfe3ff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#22344f" stopOpacity="0.98" />
        </linearGradient>
        <linearGradient id={u("rim")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.15" />
        </linearGradient>
        <clipPath id={u("bodyClip")}>
          <path d={CAR_BODY} />
        </clipPath>
        <radialGradient id={u("head")}>
          <stop offset="0" stopColor="#fff8dc" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#ffe6a0" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffe6a0" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="184" cy="126" rx="172" ry="9" fill="#000" opacity="0.55" />

      <path d={CAR_BODY} fill={`url(#${u("body")})`} />
      {/* قوس چرخ‌ها */}
      <g clipPath={`url(#${u("bodyClip")})`}>
        <circle cx="76" cy="100" r="31" fill="#04070d" />
        <circle cx="288" cy="100" r="31" fill="#04070d" />
      </g>
      {wheel(76)}
      {wheel(288)}
      <path d={CAR_BODY} fill="none" stroke={`url(#${u("rim")})`} strokeWidth="1.6" />
      <path d="M 42 74 C 140 62 258 62 330 72" stroke="#fff" strokeOpacity="0.28" strokeWidth="2" fill="none" />
      <path d="M 58 88 C 150 84 262 84 344 88" stroke="#000" strokeOpacity="0.18" strokeWidth="2" fill="none" />

      <path d="M 106 62 C 123 43 148 34 176 33 L 232 33 C 258 35 278 46 294 63 Z" fill={`url(#${u("glass")})`} />
      <path d="M 200 33 L 202 63" stroke="#080d16" strokeWidth="4" opacity="0.7" />
      <path d="M 108 61 C 124 45 148 37 176 36 L 230 36 C 254 38 272 47 287 61" stroke="#dceaff" strokeOpacity="0.35" strokeWidth="1.4" fill="none" />

      <path d="M 100 66 L 88 60 L 88 68 Z" fill={c3} />

      <path d="M 150 66 L 148 108" stroke="#000" strokeOpacity="0.22" strokeWidth="1.4" />
      <path d="M 232 66 L 232 108" stroke="#000" strokeOpacity="0.22" strokeWidth="1.4" />
      <rect x="196" y="80" width="22" height="3.4" rx="1.7" fill="#000" opacity="0.45" />

      <path d="M 314 72 L 346 79 L 344 88 L 312 82 Z" fill="#fff6cf" />
      <path d="M 16 78 L 34 80 L 33 90 L 16 88 Z" fill="#ff5d73" />
      <path d="M 338 92 L 350 96 L 348 101 L 336 98 Z" fill="#0a1220" opacity="0.55" />

      <motion.circle
        cx="344"
        cy="82"
        r="24"
        fill={`url(#${u("head")})`}
        initial={false}
        animate={{ opacity: headlightsOn ? 1 : 0.18 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
      />
      {!reduce && headlightsOn && (
        <motion.circle
          cx="344"
          cy="82"
          r="12"
          fill="#fff8dc"
          animate={{ opacity: [0.55, 0.95, 0.55] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
        />
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* ۱) در مسیر — کشتی حمل خودرو، دبی تا چابهار                         */
/* ------------------------------------------------------------------ */

function TransitScene() {
  const reduce = useReducedMotion();
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (n: string) => `${n}-${raw}`;

  return (
    <div className="relative w-full">
      <div className="relative h-[200px] w-full overflow-hidden bg-[#08111d] sm:h-[320px]">
        <svg
          viewBox="0 0 800 400"
          preserveAspectRatio="xMidYMax slice"
          className="absolute inset-0 size-full"
          role="presentation"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={u("sky")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#050a13" />
              <stop offset="0.55" stopColor="#0a1a2b" />
              <stop offset="1" stopColor="#1b3a4f" />
            </linearGradient>
            <radialGradient id={u("sun")}>
              <stop offset="0" stopColor="#ffe0a3" stopOpacity="0.95" />
              <stop offset="0.35" stopColor="#f6bd4f" stopOpacity="0.34" />
              <stop offset="1" stopColor="#f6bd4f" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={u("sea")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#17405a" />
              <stop offset="0.4" stopColor="#0d2a3d" />
              <stop offset="1" stopColor="#061420" />
            </linearGradient>
            <linearGradient id={u("horizonGlow")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f6bd4f" stopOpacity="0" />
              <stop offset="0.6" stopColor="#f0b06a" stopOpacity="0.28" />
              <stop offset="1" stopColor="#f6bd4f" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={u("glitter")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffe1a8" stopOpacity="0.5" />
              <stop offset="1" stopColor="#ffe1a8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={u("hull")} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#3f6180" />
              <stop offset="0.5" stopColor="#24405a" />
              <stop offset="1" stopColor="#122434" />
            </linearGradient>
            <linearGradient id={u("deck")} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#9fb2c7" />
              <stop offset="0.5" stopColor="#e7eef8" />
              <stop offset="1" stopColor="#a8bdd3" />
            </linearGradient>
            <clipPath id={u("hullClip")}>
              <path d={SHIP_HULL} />
            </clipPath>
          </defs>

          {/* آسمان */}
          <rect width="800" height="400" fill={`url(#${u("sky")})`} />
          {[
            [82, 62],
            [168, 38],
            [246, 88],
            [418, 46],
            [512, 74],
            [660, 40],
            [726, 96],
          ].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={i % 3 === 0 ? 1.2 : 0.9} fill="#cfe1f5" opacity="0.32" />
          ))}

          {/* خورشید و هاله */}
          <circle cx="545" cy="176" r="108" fill={`url(#${u("sun")})`} />
          <circle cx="545" cy="176" r="21" fill="#ffe8b6" opacity="0.9" />

          {/* خط افق */}
          <rect x="0" y="180" width="800" height="52" fill={`url(#${u("horizonGlow")})`} />
          <rect x="0" y="204" width="800" height="6" fill="#2b5876" opacity="0.5" />

          {/* افق دبی */}
          <g fill="#06121d" opacity="0.92">
            <path d="M 96 208 L 96 178 L 104 178 L 104 208 Z" />
            <path d="M 110 208 L 110 160 L 118 160 L 118 208 Z" />
            <path d="M 124 208 L 124 150 L 130 142 L 136 150 L 136 208 Z" />
            <path d="M 142 208 L 142 172 L 154 172 L 154 208 Z" />
            <path d="M 158 208 L 158 138 L 166 138 L 166 208 Z" />
            <path d="M 170 208 L 170 164 L 178 156 L 186 164 L 186 208 Z" />
            <path d="M 190 208 L 190 180 L 206 180 L 206 208 Z" />
            <path d="M 210 208 L 210 190 L 236 190 L 236 208 Z" />
          </g>
          <circle cx="128" cy="141" r="1.6" fill="#f6bd4f" opacity="0.5" />

          {/* افق چابهار: جرثقیل بندری و کانتینر */}
          <g stroke="#06121d" strokeWidth="4" fill="none" opacity="0.9">
            <path d="M 668 208 L 668 166 L 704 166" />
            <path d="M 668 176 L 690 166" />
            <path d="M 700 208 L 700 172 L 736 172" />
            <path d="M 700 182 L 722 172" />
          </g>
          <g fill="#06121d" opacity="0.9">
            <rect x="656" y="192" width="22" height="16" />
            <rect x="682" y="186" width="16" height="22" />
            <rect x="704" y="196" width="34" height="12" />
          </g>

          {/* دریا */}
          <rect x="0" y="208" width="800" height="192" fill={`url(#${u("sea")})`} />

          {/* انعکاس خورشید روی آب */}
          <path d="M 492 210 L 600 210 L 574 348 L 518 348 Z" fill={`url(#${u("glitter")})`} opacity="0.7" />
          <path d="M 522 210 L 570 210 L 556 302 L 534 302 Z" fill="#ffe9bd" opacity="0.16" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <motion.rect
              key={i}
              x={496 - i * 3}
              y={216 + i * 18}
              width={62 + i * 8}
              height="2"
              rx="1"
              fill="#ffdda2"
              initial={{ opacity: 0 }}
              animate={reduce ? { opacity: 0.22 } : { opacity: [0.08, 0.4, 0.08], x: [0, 5, 0] }}
              transition={{ duration: 3.2 + i * 0.35, repeat: Infinity, ease: "easeInOut", delay: i * 0.22 }}
            />
          ))}

          {/* موج‌های دور */}
          <motion.path
            d={WAVE_FAR}
            fill="none"
            stroke="#8fbed6"
            strokeWidth="1.3"
            opacity="0.26"
            animate={reduce ? undefined : { x: [0, -180] }}
            transition={{ duration: 9, repeat: Infinity, ease: "linear" }}
          />
          <motion.path
            d={WAVE_MID}
            fill="none"
            stroke="#7fb0cb"
            strokeWidth="1.5"
            opacity="0.26"
            animate={reduce ? undefined : { x: [0, -220] }}
            transition={{ duration: 12, repeat: Infinity, ease: "linear" }}
          />

          {/* کشتی */}
          <motion.g
            animate={reduce ? undefined : { y: [0, -3.5, 0, 2.5, 0] }}
            transition={{ duration: 5.8, repeat: Infinity, ease: "easeInOut" }}
          >
            <g transform="translate(400 304) scale(1.12)">
              {/* رد موج پشت کشتی */}
              <path
                d="M -148 -4 C -206 -2 -264 10 -330 22"
                stroke="#cfe8f5"
                strokeOpacity="0.16"
                strokeWidth="16"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M -148 -8 C -212 -8 -270 2 -342 12"
                stroke="#e7f4fb"
                strokeOpacity="0.3"
                strokeWidth="3"
                strokeLinecap="round"
                fill="none"
              />
              <motion.path
                d="M -150 -10 C -216 -12 -276 -2 -348 8"
                stroke="#ffffff"
                strokeOpacity="0.2"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray="7 13"
                fill="none"
                animate={reduce ? undefined : { strokeDashoffset: [0, -40] }}
                transition={{ duration: 3.4, repeat: Infinity, ease: "linear" }}
              />

              <motion.g
                style={{ transformBox: "fill-box", transformOrigin: "52% 94%" }}
                animate={reduce ? undefined : { rotate: [-0.85, 0.55, -0.85] }}
                transition={{ duration: 4.6, repeat: Infinity, ease: "easeInOut" }}
              >
                {/* بدنه */}
                <path d={SHIP_HULL} fill={`url(#${u("hull")})`} />
                <path d={SHIP_HULL} fill="none" stroke="#a9cde8" strokeOpacity="0.34" strokeWidth="1.2" />
                <path d="M 106 -86 C 132 -86 150 -70 158 -44 L 164 -18" fill="none" stroke="#f6bd4f" strokeOpacity="0.3" strokeWidth="2" />
                <path d="M -150 -5 C -60 -9 40 -9 150 -5" stroke="#cfe8f5" strokeOpacity="0.36" strokeWidth="2.5" fill="none" />

                <g clipPath={`url(#${u("hullClip")})`}>
                  {/* نوار طلایی، نوار آب و ردیف عرشه‌ها */}
                  <rect x="-170" y="-30" width="350" height="3" fill="#f6bd4f" opacity="0.5" />
                  <rect x="-170" y="-11" width="350" height="5" fill="#081521" opacity="0.9" />
                  {[-80, -50].map((y, row) => (
                    <g key={row}>
                      <rect x="-152" y={y} width="266" height="22" fill="#0b1b28" />
                      {Array.from({ length: 8 }).map((_, i) => {
                        const c = ["#f6bd4f", "#5d7bff", "#34d6b0", "#e6ecf7", "#ff8f3f"][(i + row) % 5];
                        return (
                          <g key={i} transform={`translate(${-146 + i * 32} ${y + 22})`}>
                            <rect x="0" y="-12" width="27" height="10" rx="3" fill={c} opacity="0.82" />
                            <rect x="7" y="-17" width="13" height="6" rx="2.4" fill={c} opacity="0.62" />
                            <circle cx="7" cy="0" r="2.4" fill="#05080e" />
                            <circle cx="20" cy="0" r="2.4" fill="#05080e" />
                          </g>
                        );
                      })}
                    </g>
                  ))}
                  {Array.from({ length: 12 }).map((_, i) => (
                    <circle key={i} cx={-130 + i * 23} cy="-16" r="1.4" fill="#ffd88a" opacity="0.45" />
                  ))}
                </g>

                {/* عرشه‌ی بالا: ریل و خودروها */}
                <path d="M -152 -104 H 110" stroke="#a8c6dd" strokeOpacity="0.4" strokeWidth="1.4" />
                {Array.from({ length: 14 }).map((_, i) => (
                  <path key={i} d={`M ${-148 + i * 20} -104 V -86`} stroke="#a8c6dd" strokeOpacity="0.24" strokeWidth="1" />
                ))}
                {[
                  { x: -56, c: "#f6bd4f" },
                  { x: -24, c: "#5d7bff" },
                  { x: 8, c: "#34d6b0" },
                  { x: 40, c: "#e6ecf7" },
                  { x: 72, c: "#ff8f3f" },
                ].map((car) => (
                  <g key={car.x} transform={`translate(${car.x} -86)`}>
                    <rect x="0" y="-11" width="26" height="10" rx="3" fill={car.c} opacity="0.95" />
                    <rect x="7" y="-16" width="13" height="6" rx="2.4" fill={car.c} opacity="0.8" />
                    <circle cx="7" cy="0" r="2.4" fill="#05080e" />
                    <circle cx="19" cy="0" r="2.4" fill="#05080e" />
                  </g>
                ))}

                {/* اتاقک فرمان و دودکش */}
                <rect x="-156" y="-146" width="80" height="60" rx="3" fill={`url(#${u("deck")})`} />
                <rect x="-156" y="-146" width="80" height="60" rx="3" fill="none" stroke="#ffffff" strokeOpacity="0.18" />
                <rect x="-150" y="-140" width="68" height="12" rx="2" fill="#5f8cb2" opacity="0.9" />
                <rect x="-150" y="-122" width="68" height="7" rx="2" fill="#3f6b8f" opacity="0.6" />
                <rect x="-150" y="-110" width="68" height="7" rx="2" fill="#3f6b8f" opacity="0.45" />
                <rect x="-140" y="-180" width="32" height="34" rx="4" fill={`url(#${u("deck")})`} />
                <rect x="-140" y="-169" width="32" height="10" fill="#f6bd4f" opacity="0.9" />
                <rect x="-140" y="-180" width="32" height="4" fill="#0a1220" opacity="0.6" />
                <path d="M -96 -146 L -96 -190" stroke="#8fa8c4" strokeWidth="2" />
                <circle cx="-96" cy="-192" r="2.2" fill="#ffd88a" />

                {/* پاشنه و کف آب جلوی سینه */}
                <motion.g
                  animate={reduce ? undefined : { opacity: [0.25, 0.6, 0.25] }}
                  transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                >
                  <path d="M 158 -8 C 176 -4 190 4 206 12" stroke="#e7f4fb" strokeOpacity="0.35" strokeWidth="3" fill="none" strokeLinecap="round" />
                  <circle cx="178" cy="-3" r="2" fill="#ffffff" opacity="0.5" />
                  <circle cx="194" cy="3" r="1.5" fill="#ffffff" opacity="0.4" />
                </motion.g>
              </motion.g>
            </g>
          </motion.g>

          {/* موج‌های نزدیک؛ جلوی بدنه */}
          <motion.path
            d={WAVE_NEAR}
            fill="none"
            stroke="#7ea9c1"
            strokeWidth="1.6"
            opacity="0.28"
            animate={reduce ? undefined : { x: [0, -280] }}
            transition={{ duration: 14, repeat: Infinity, ease: "linear" }}
          />
          <motion.path
            d={WAVE_FRONT}
            fill="none"
            stroke="#5f93ad"
            strokeWidth="1.8"
            opacity="0.24"
            animate={reduce ? undefined : { x: [0, -340] }}
            transition={{ duration: 17, repeat: Infinity, ease: "linear" }}
          />
        </svg>
      </div>

      {/* مسیر دریایی دبی → چابهار */}
      <div className="relative border-t border-line/70 bg-[linear-gradient(180deg,rgba(10,20,32,0.35),rgba(8,16,26,0.92))] px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2 sm:gap-3" dir="ltr">
          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-muted">
            دبی
            <span className="text-[12px] leading-none">🇦🇪</span>
          </span>

          <div className="relative h-8 flex-1 sm:h-10">
            <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
              <defs>
                <linearGradient id={u("route")} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#5d7bff" stopOpacity="0.55" />
                  <stop offset="0.5" stopColor="#f6bd4f" stopOpacity="0.75" />
                  <stop offset="1" stopColor="#34d6b0" stopOpacity="0.6" />
                </linearGradient>
              </defs>
              <motion.path
                d="M 4 8 Q 50 36 96 8"
                fill="none"
                stroke={`url(#${u("route")})`}
                strokeWidth="2"
                strokeDasharray="5 6"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity="0.9"
                animate={reduce ? undefined : { strokeDashoffset: [0, -20] }}
                transition={{ duration: 2.6, repeat: Infinity, ease: "linear" }}
              />
            </svg>

            {[
              { left: 4, top: 20 },
              { left: 96, top: 20 },
            ].map((p, i) => (
              <span
                key={i}
                className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gold/80 shadow-[0_0_8px_rgb(246_189_79/0.7)]"
                style={{ left: `${p.left}%`, top: `${p.top}%` }}
              />
            ))}

            {reduce ? (
              <span
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_2px_rgb(246_189_79/0.85)]"
                style={{ left: "50%", top: `${ROUTE[12].top}%` }}
              />
            ) : (
              <motion.span
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_2px_rgb(246_189_79/0.85)]"
                animate={{
                  left: ROUTE.map((p) => `${p.left}%`),
                  top: ROUTE.map((p) => `${p.top}%`),
                  opacity: [0, 0.35, ...ROUTE.slice(2, 23).map(() => 1), 0.35, 0],
                }}
                transition={{ duration: 12, repeat: Infinity, ease: "linear" }}
              />
            )}
          </div>

          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-muted">
            چابهار
            <span className="text-[12px] leading-none">🇮🇷</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ۲) در انبار — ورود، پارک و روشن شدن چراغ‌ها                        */
/* ------------------------------------------------------------------ */

const LAMPS = [200, 300, 400, 500, 600];

function WarehouseScene() {
  const reduce = useReducedMotion();
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (n: string) => `${n}-${raw}`;

  return (
    <div className="relative h-[200px] w-full overflow-hidden bg-[#080e17] sm:h-[320px]">
      <svg
        viewBox="0 0 800 400"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 size-full"
        role="presentation"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={u("wall")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#16233a" />
            <stop offset="0.55" stopColor="#0e1929" />
            <stop offset="1" stopColor="#08101b" />
          </linearGradient>
          <linearGradient id={u("floor")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a3b52" />
            <stop offset="0.55" stopColor="#182438" />
            <stop offset="1" stopColor="#0a121d" />
          </linearGradient>
          <linearGradient id={u("cone")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe3ad" stopOpacity="0.5" />
            <stop offset="0.5" stopColor="#ffd899" stopOpacity="0.16" />
            <stop offset="1" stopColor="#ffd899" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={u("door")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe9c2" stopOpacity="0.5" />
            <stop offset="0.45" stopColor="#f7c176" stopOpacity="0.28" />
            <stop offset="1" stopColor="#f6bd4f" stopOpacity="0.1" />
          </linearGradient>
          <linearGradient id={u("doorSpill")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f6bd4f" stopOpacity="0.18" />
            <stop offset="1" stopColor="#f6bd4f" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={u("pool")}>
            <stop offset="0" stopColor="#ffe0a6" stopOpacity="0.4" />
            <stop offset="1" stopColor="#ffe0a6" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={u("fade")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0a1320" stopOpacity="0" />
            <stop offset="0.55" stopColor="#0a1320" stopOpacity="0.75" />
            <stop offset="1" stopColor="#0a1320" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id={u("beam")} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff2c9" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ffe1a0" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* پشت صحنه: دیوارها و سقف با پرسپکتیو */}
        <rect width="800" height="400" fill="#060b13" />
        <rect x="140" y="60" width="520" height="250" fill={`url(#${u("wall")})`} />
        <polygon points="0,0 140,60 140,310 0,400" fill="#091120" />
        <polygon points="800,0 660,60 660,310 800,400" fill="#0a1220" />
        <polygon points="0,0 800,0 660,60 140,60" fill="#0c1524" />
        <polygon points="0,400 800,400 660,310 140,310" fill={`url(#${u("floor")})`} />

        {/* پرسپکتیو کف و نورِ درِ ورودی */}
        <g stroke="#5b7a99" strokeOpacity="0.14" strokeWidth="1.2">
          {[-320, -190, -95, 95, 190, 320].map((d) => (
            <path key={d} d={`M ${400 + d * 0.33} 310 L ${400 + d} 400`} />
          ))}
          {[320, 332, 350, 372, 396].map((y) => (
            <path key={y} d={`M ${140 - (y - 310) * 1.55} ${y} H ${660 + (y - 310) * 1.55}`} />
          ))}
        </g>
        <polygon points="470,310 620,310 706,400 372,400" fill={`url(#${u("doorSpill")})`} />

        {/* تیرهای سقف */}
        {[
          "M 0 12 H 800",
          "M 24 34 H 776",
          "M 62 56 H 738",
        ].map((d, i) => (
          <path key={i} d={d} stroke="#17263c" strokeWidth={2 - i * 0.4} opacity="0.9" />
        ))}
        <path d="M 140 60 V 310" stroke="#16243a" strokeWidth="2" opacity="0.8" />
        <path d="M 660 60 V 310" stroke="#16243a" strokeWidth="2" opacity="0.8" />
        <rect x="140" y="307" width="520" height="4" fill="#37536f" opacity="0.55" />

        {/* درز پنل‌های فلزی دیوار پشتی */}
        <g stroke="#8fb6d8" strokeOpacity="0.07" strokeWidth="1.4">
          {Array.from({ length: 12 }).map((_, i) => (
            <path key={i} d={`M ${160 + i * 44} 62 V 309`} />
          ))}
          {[120, 200, 280].map((y) => (
            <path key={y} d={`M 142 ${y} H 658`} />
          ))}
        </g>

        {/* درِ ورودی بزرگ */}
        <g>
          <rect x="456" y="96" width="180" height="10" rx="2" fill="#33506d" />
          {[456, 626].map((x) => (
            <rect key={x} x={x} y="104" width="10" height="208" fill="#2a4058" />
          ))}
          <rect x="464" y="104" width="164" height="208" rx="4" fill="#0a1421" stroke="#294059" strokeWidth="2" />
          <rect x="470" y="112" width="152" height="198" rx="3" fill={`url(#${u("door")})`} />
          {Array.from({ length: 8 }).map((_, i) => (
            <path key={i} d={`M 470 ${126 + i * 24} H 622`} stroke="#f6bd4f" strokeOpacity="0.16" strokeWidth="1.6" />
          ))}
          <rect x="470" y="298" width="152" height="12" fill="#f6bd4f" opacity="0.16" />
          <motion.rect
            x="470"
            y="112"
            width="152"
            height="198"
            rx="3"
            fill="none"
            stroke="#f6bd4f"
            strokeOpacity="0.35"
            strokeWidth="1.6"
            initial={{ opacity: 0 }}
            animate={reduce ? { opacity: 0.7 } : { opacity: [0.15, 0.7, 0.35] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          />
        </g>

        {/* قفسه‌ی انبار و کارتن‌ها */}
        <g>
          {[222, 274].map((y) => (
            <rect key={y} x="150" y={y} width="152" height="4" rx="1.5" fill="#37536f" />
          ))}
          <rect x="150" y="304" width="152" height="4" rx="1.5" fill="#2a4058" opacity="0.7" />
          {[150, 298].map((x) => (
            <rect key={x} x={x} y="164" width="4" height="142" fill="#2a4058" />
          ))}
          {[
            [158, 186, 34, 36],
            [198, 190, 40, 32],
            [244, 186, 46, 36],
            [158, 238, 40, 36],
            [204, 242, 34, 32],
            [244, 238, 46, 36],
            [160, 268, 44, 36],
            [210, 272, 38, 32],
            [254, 268, 36, 36],
          ].map(([x, y, w, h], i) => (
            <g key={i}>
              <rect x={x} y={y} width={w} height={h} rx="2" fill="#22364d" stroke="#3a5573" strokeWidth="1" />
              <rect x={x} y={y} width={w} height="3" rx="1.5" fill="#517697" opacity="0.55" />
            </g>
          ))}
        </g>

        {/* ستون‌های نزدیک با نوار ایمنی */}
        {[
          { x: 58, w: 62 },
          { x: 682, w: 62 },
        ].map((p) => (
          <g key={p.x}>
            <rect x={p.x} y="0" width={p.w} height="400" fill="#0b1220" />
            <rect x={p.x} y="0" width={p.w} height="400" fill="none" stroke="#17253a" strokeWidth="2" />
            <rect x={p.x} y="286" width={p.w} height="20" fill="#f6bd4f" opacity="0.28" />
            <rect x={p.x} y="306" width={p.w} height="20" fill="#f6bd4f" opacity="0.14" />
          </g>
        ))}

        {/* چراغ‌های سقف + مخروط نور (به‌ترتیب روشن می‌شوند) */}
        {LAMPS.map((x, i) => (
          <g key={x}>
            <motion.polygon
              points={`${x - 20},58 ${x + 20},58 ${x + 104},336 ${x - 104},336`}
              fill={`url(#${u("cone")})`}
              initial={reduce ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.9, delay: reduce ? 0 : 0.15 + i * 0.17, ease: "easeOut" }}
            />
            <motion.rect
              x={x - 22}
              y="52"
              width="44"
              height="6"
              rx="3"
              fill="#f7fbff"
              initial={reduce ? { opacity: 1 } : { opacity: 0.15 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: reduce ? 0 : 0.15 + i * 0.17, ease: "easeOut" }}
            />
            <motion.rect
              x={x - 34}
              y="42"
              width="68"
              height="10"
              rx="4"
              fill="#132133"
              stroke="#22354d"
              strokeWidth="1.2"
            />
          </g>
        ))}

        {/* انعکاس خودرو روی کف */}
        <motion.g
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 0.26 }}
          transition={{ duration: 1.4, delay: reduce ? 0 : 1.6, ease: "easeOut" }}
        >
          <g transform="translate(400 316) scale(1.15) translate(-180 -126) translate(0 252) scale(1 -1) translate(368 0) scale(-1 1)">
            <CinemaCar paint={["#dfe7f3", "#95a1b6", "#333d4f"]} headlightsOn reduce={true} />
          </g>
        </motion.g>
        <rect x="0" y="300" width="800" height="100" fill={`url(#${u("fade")})`} />

        {/* نور روی کف */}
        <motion.ellipse
          cx="400"
          cy="332"
          rx="215"
          ry="38"
          fill={`url(#${u("pool")})`}
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.2, delay: reduce ? 0 : 0.9, ease: "easeOut" }}
        />

        {/* خطوط جای پارک */}
        <g opacity="0.8">
          <path d="M 300 312 L 246 398" stroke="#f6bd4f" strokeWidth="3" strokeOpacity="0.6" />
          <path d="M 500 312 L 554 398" stroke="#f6bd4f" strokeWidth="3" strokeOpacity="0.6" />
          <path d="M 272 372 H 528" stroke="#f6bd4f" strokeWidth="2.5" strokeDasharray="12 14" strokeOpacity="0.4" />
          <path d="M 356 340 H 444" stroke="#9fb2c7" strokeWidth="2" strokeOpacity="0.22" />
        </g>

        {/* سایه‌ی تماس خودرو با کف */}
        <ellipse cx="400" cy="319" rx="204" ry="13" fill="#04070c" opacity="0.55" />

        {/* خودرو وارد می‌شود و پارک می‌کند */}
        <motion.g
          initial={reduce ? false : { x: 430, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: reduce ? 0 : 2.2, ease: EASE, delay: reduce ? 0 : 0.55 }}
        >
          <motion.g
            initial={reduce ? false : { y: 0 }}
            animate={reduce ? { y: 0 } : { y: [0, 0, 5, 0] }}
            transition={{ duration: 2.6, times: [0, 0.78, 0.88, 1], ease: "easeOut", delay: 0.55 }}
          >
            {/* خودرو از در سمت راست وارد می‌شود و به چپ می‌رود؛ پس جلوی آن هم باید رو به چپ باشد */}
            <g transform="translate(400 316) scale(1.15) translate(-180 -126) translate(368 0) scale(-1 1)">
              {/* چراغ‌های جلو */}
              <motion.polygon
                points="352,64 556,26 556,146 352,102"
                fill={`url(#${u("beam")})`}
                initial={reduce ? { opacity: 0.22 } : { opacity: 0 }}
                animate={reduce ? { opacity: 0.22 } : { opacity: [0, 0.28, 0.16] }}
                transition={{ duration: 2.2, delay: reduce ? 0 : 0.9, ease: "easeOut" }}
              />
              <CinemaCar paint={["#e9f0fa", "#98a4b8", "#39435a"]} headlightsOn reduce={reduce} />
            </g>
          </motion.g>
        </motion.g>

        {/* تأیید پارک و آماده‌بودن */}
        <g transform="translate(586 148)">
          <motion.g
            style={{ transformBox: "fill-box", transformOrigin: "center" }}
            initial={reduce ? false : { scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: reduce ? 0 : 2.5, type: "spring", stiffness: 300, damping: 18 }}
          >
            <circle r="19" fill="#0b1421" stroke="#f6bd4f" strokeOpacity="0.65" strokeWidth="1.4" />
            <circle r="19" fill="#f6bd4f" opacity="0.12" />
            <path d="M -7 -1 L -2 5 L 8 -6" fill="none" stroke="#f6bd4f" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </motion.g>
          {!reduce && (
            <motion.circle
              r="19"
              fill="none"
              stroke="#f6bd4f"
              strokeOpacity="0.5"
              strokeWidth="1.2"
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
              initial={{ opacity: 0 }}
              animate={{ scale: [1, 1.9], opacity: [0.45, 0] }}
              transition={{ duration: 2.6, repeat: Infinity, repeatDelay: 1.6, delay: 2.9, ease: "easeOut" }}
            />
          )}
        </g>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ۳) تحویل شده — نورپردازی صحنه، درخشش بدنه و جشن                     */
/* ------------------------------------------------------------------ */

const MOTES = [
  [268, 328, 0.0, 3.4],
  [296, 336, 0.6, 2.8],
  [330, 330, 1.2, 3.9],
  [356, 340, 0.3, 3.1],
  [392, 334, 1.6, 2.6],
  [420, 342, 0.9, 3.6],
  [452, 332, 2.0, 3.0],
  [486, 338, 1.4, 3.8],
  [512, 330, 0.2, 2.9],
  [542, 336, 1.8, 3.3],
  [300, 344, 2.4, 3.2],
  [372, 326, 2.8, 2.7],
  [442, 328, 3.1, 3.5],
  [504, 344, 2.2, 3.1],
  [238, 340, 1.1, 3.7],
  [566, 342, 0.7, 2.8],
];

function DeliveredScene() {
  const reduce = useReducedMotion();
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (n: string) => `${n}-${raw}`;

  return (
    <div className="relative h-[200px] w-full overflow-hidden bg-[#080d15] sm:h-[320px]">
      <svg
        viewBox="0 0 800 400"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 size-full"
        role="presentation"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={u("stage")} cx="0.5" cy="0.42" r="0.75">
            <stop offset="0" stopColor="#20304a" />
            <stop offset="0.45" stopColor="#111a28" />
            <stop offset="1" stopColor="#060b12" />
          </radialGradient>
          <radialGradient id={u("seal")}>
            <stop offset="0" stopColor="#fff3c9" />
            <stop offset="0.55" stopColor="#f6bd4f" />
            <stop offset="1" stopColor="#dd911d" />
          </radialGradient>
          <radialGradient id={u("halo")}>
            <stop offset="0" stopColor="#f6bd4f" stopOpacity="0.3" />
            <stop offset="0.55" stopColor="#f6bd4f" stopOpacity="0.08" />
            <stop offset="1" stopColor="#f6bd4f" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={u("pool")}>
            <stop offset="0" stopColor="#fff0c8" stopOpacity="0.42" />
            <stop offset="0.6" stopColor="#f6bd4f" stopOpacity="0.14" />
            <stop offset="1" stopColor="#f6bd4f" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={u("beam")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffecc4" stopOpacity="0.34" />
            <stop offset="0.7" stopColor="#ffecc4" stopOpacity="0.1" />
            <stop offset="1" stopColor="#ffecc4" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={u("sweep")} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.65" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={u("fade")} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0a121c" stopOpacity="0" />
            <stop offset="0.5" stopColor="#0a121c" stopOpacity="0.8" />
            <stop offset="1" stopColor="#0a121c" stopOpacity="0.98" />
          </linearGradient>
          <clipPath id={u("carClip")} clipPathUnits="userSpaceOnUse">
            <path d={CAR_BODY} transform="translate(400 340) scale(1.15) translate(-180 -126)" />
          </clipPath>
        </defs>

        <rect width="800" height="400" fill={`url(#${u("stage")})`} />
        <rect x="0" y="296" width="800" height="104" fill="#070d15" />
        <rect x="0" y="296" width="800" height="1.5" fill="#22344c" opacity="0.6" />

        {/* نورهای محیط که ابتدا روشن می‌شوند */}
        <motion.g
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.1, delay: reduce ? 0 : 0.1, ease: "easeOut" }}
        >
          <polygon points="250,0 288,0 372,330 132,330" fill={`url(#${u("beam")})`} />
        </motion.g>
        <motion.g
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.1, delay: reduce ? 0 : 0.4, ease: "easeOut" }}
        >
          <polygon points="512,0 550,0 668,330 428,330" fill={`url(#${u("beam")})`} />
        </motion.g>

        <motion.ellipse
          cx="400"
          cy="238"
          rx="290"
          ry="170"
          fill={`url(#${u("halo")})`}
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.3, delay: reduce ? 0 : 0.5, ease: "easeOut" }}
        />

        {/* حلقه‌های نور */}
        {!reduce &&
          [0, 1].map((i) => (
            <motion.circle
              key={i}
              cx="400"
              cy="250"
              r="70"
              fill="none"
              stroke="#f6bd4f"
              strokeWidth="1.2"
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
              initial={{ opacity: 0 }}
              animate={{ scale: [0.7, 1.75], opacity: [0.4, 0] }}
              transition={{ duration: 3.4, repeat: Infinity, repeatDelay: 2.2, delay: 1.1 + i * 1.7, ease: "easeOut" }}
            />
          ))}

        {/* انعکاس روی کف */}
        <motion.g
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 0.2 }}
          transition={{ duration: 1.6, delay: reduce ? 0 : 1.4, ease: "easeOut" }}
        >
          <g transform="translate(400 340) scale(1.15) translate(-180 -126) translate(0 252) scale(1 -1)">
            <CinemaCar paint={["#f6f9fd", "#b4c0d3", "#46526b"]} headlightsOn reduce />
          </g>
        </motion.g>
        <rect x="0" y="332" width="800" height="68" fill={`url(#${u("fade")})`} />

        {/* برکه‌ی نور روی کف */}
        <motion.ellipse
          cx="400"
          cy="342"
          rx="252"
          ry="42"
          fill={`url(#${u("pool")})`}
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.4, delay: reduce ? 0 : 0.7, ease: "easeOut" }}
        />

        {/* خودرو به‌تدریج نمایان می‌شود */}
        <motion.g
          initial={reduce ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1.3, delay: reduce ? 0 : 0.75, ease: EASE }}
        >
          <g transform="translate(400 340) scale(1.15) translate(-180 -126)">
            <CinemaCar paint={["#f6f9fd", "#b4c0d3", "#46526b"]} headlightsOn reduce={reduce} />
          </g>
        </motion.g>

        {/* درخشش نرم روی بدنه */}
        {!reduce && (
          <g clipPath={`url(#${u("carClip")})`}>
            <motion.g
              animate={{ x: [-260, 520] }}
              transition={{ duration: 3.2, repeat: Infinity, repeatDelay: 2.4, delay: 1.9, ease: "easeInOut" }}
            >
              <rect x="-40" y="150" width="86" height="160" fill={`url(#${u("sweep")})`} transform="skewX(-16)" opacity="0.55" />
            </motion.g>
          </g>
        )}

        {/* ذرات نور */}
        {!reduce &&
          MOTES.map(([x, y, d, dur], i) => (
            <motion.circle
              key={i}
              cx={x}
              cy={y}
              r={i % 4 === 0 ? 2 : 1.4}
              fill={i % 3 === 0 ? "#ffe3a3" : "#8ff0d8"}
              initial={{ opacity: 0, y: 0 }}
              animate={{ opacity: [0, 0.9, 0], y: [0, -84] }}
              transition={{ duration: dur, repeat: Infinity, repeatDelay: 1.1, delay: 1.2 + d, ease: "easeOut" }}
            />
          ))}

        {/* تیک موفقیت بزرگ */}
        <g transform="translate(400 92)">
          <motion.g
            style={{ transformBox: "fill-box", transformOrigin: "center" }}
            initial={reduce ? false : { scale: 0.35, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: reduce ? 0 : 1.85, type: "spring", stiffness: 210, damping: 17 }}
          >
            <circle r="43" fill="#0b1421" stroke="#f6bd4f" strokeOpacity="0.5" strokeWidth="1.4" />
            <circle r="39" fill={`url(#${u("seal")})`} />
            <circle r="39" fill="none" stroke="#ffffff" strokeOpacity="0.38" strokeWidth="1" />
            <motion.path
              d="M -15 0 L -5 11 L 16 -10"
              fill="none"
              stroke="#14202f"
              strokeWidth="5.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.55, delay: reduce ? 0 : 2.25, ease: "easeOut" }}
            />
          </motion.g>
          {!reduce && (
            <motion.circle
              r="43"
              fill="none"
              stroke="#f6bd4f"
              strokeOpacity="0.45"
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
              initial={{ opacity: 0 }}
              animate={{ scale: [1, 1.7], opacity: [0.4, 0] }}
              transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 1.4, delay: 2.4, ease: "easeOut" }}
            />
          )}
        </g>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function StatusScene({ status }: { status: TrackStatus }) {
  if (status === "in_transit") return <TransitScene />;
  if (status === "in_warehouse") return <WarehouseScene />;
  return <DeliveredScene />;
}
