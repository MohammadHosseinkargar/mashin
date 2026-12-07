"use client";

import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Expand, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn, toFa } from "@/lib/format";
import { imageList } from "@/lib/image-url";
import { CarArt } from "./car-art";

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const STEP = 0.5;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** یک تصویر قابل زوم: دکمه‌ها، چرخ ماوس، دابل‌کلیک/دابل‌تپ، پینچ با دو انگشت و کشیدن برای جابه‌جایی */
function ZoomStage({ src, alt }: { src: string; alt: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [smooth, setSmooth] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: "pan"; sx: number; sy: number; ox: number; oy: number } | { kind: "pinch"; dist: number; s: number } | null>(null);
  const lastTap = useRef(0);

  /** نگه داشتن تصویر در محدوده تا از قاب بیرون نرود */
  const limit = useCallback((s: number, x: number, y: number) => {
    const r = box.current?.getBoundingClientRect();
    const mx = r ? (r.width * (s - 1)) / 2 : 0;
    const my = r ? (r.height * (s - 1)) / 2 : 0;
    return { s, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  }, []);

  /** زوم حول نقطه‌ی (cx, cy) نسبت به مرکز قاب */
  const zoomAt = useCallback((next: number, cx = 0, cy = 0) => {
    setView((v) => {
      const s = clampZoom(next);
      if (s === MIN_ZOOM) return { s, x: 0, y: 0 };
      const k = s / v.s;
      return limit(s, cx - k * (cx - v.x), cy - k * (cy - v.y));
    });
  }, [limit]);

  const rel = useCallback((clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect();
    return r ? { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) } : { x: 0, y: 0 };
  }, []);

  // مرورگر نباید خودش صفحه را زوم یا اسکرول کند؛ پس شنونده‌ی غیر passive می‌گذاریم
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setSmooth(false);
      const p = rel(e.clientX, e.clientY);
      zoomAt(view.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p.x, p.y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [view.s, zoomAt, rel]);

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setSmooth(false);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s };
    } else {
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
      // دابل‌تپ روی صفحه‌ی لمسی (برای ماوس از رویداد dblclick استفاده می‌شود)
      const now = Date.now();
      if (e.pointerType === "mouse") return;
      if (now - lastTap.current < 300) {
        const p = rel(e.clientX, e.clientY);
        setSmooth(true);
        if (view.s > 1) zoomAt(1);
        else zoomAt(2.5, p.x, p.y);
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = rel((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomAt(g.s * (dist / g.dist), mid.x, mid.y);
    } else if (g.kind === "pan" && view.s > 1) {
      setView((v) => limit(v.s, g.ox + (e.clientX - g.sx), g.oy + (e.clientY - g.sy)));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const rest = [...pointers.current.values()][0];
    gesture.current = rest ? { kind: "pan", sx: rest.x, sy: rest.y, ox: view.x, oy: view.y } : null;
  };

  const press = (next: number) => { setSmooth(true); zoomAt(next); };

  return (
    <div className="relative size-full">
      <div
        ref={box}
        className={cn("size-full touch-none select-none overflow-hidden", view.s > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onDoubleClick={(e) => { if ((e.nativeEvent as PointerEvent).pointerType && (e.nativeEvent as PointerEvent).pointerType !== "mouse") return; const p = rel(e.clientX, e.clientY); setSmooth(true); if (view.s > 1) zoomAt(1); else zoomAt(2.5, p.x, p.y); }}
      >
        <img
          src={src} alt={alt} draggable={false}
          className={cn("size-full object-contain will-change-transform", smooth && "transition-transform duration-200 ease-out")}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
        />
      </div>
      <div className="absolute bottom-4 start-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-black/65 p-1.5 backdrop-blur-md" dir="ltr">
        <button type="button" onClick={() => press(view.s - STEP)} disabled={view.s <= MIN_ZOOM} aria-label="کوچک‌نمایی" className="grid size-10 place-items-center rounded-xl transition hover:bg-white/15 disabled:opacity-35"><ZoomOut className="size-5" /></button>
        <span className="min-w-12 text-center text-xs font-bold tabular-nums" aria-live="polite">{toFa(Math.round(view.s * 100))}٪</span>
        <button type="button" onClick={() => press(view.s + STEP)} disabled={view.s >= MAX_ZOOM} aria-label="بزرگ‌نمایی" className="grid size-10 place-items-center rounded-xl transition hover:bg-white/15 disabled:opacity-35"><ZoomIn className="size-5" /></button>
        <button type="button" onClick={() => press(1)} disabled={view.s === MIN_ZOOM} aria-label="بازنشانی زوم" className="grid size-10 place-items-center rounded-xl transition hover:bg-white/15 disabled:opacity-35"><RotateCcw className="size-4" /></button>
      </div>
    </div>
  );
}

/** نمای تمام‌صفحه‌ی تصاویر با زوم و حرکت بین تصاویر */
function Lightbox({ images, index, title, onIndex, onClose }: { images: string[]; index: number; title: string; onIndex: (i: number) => void; onClose: () => void }) {
  const many = images.length > 1;
  const go = useCallback((d: number) => onIndex((index + d + images.length) % images.length), [index, images.length, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (many && e.key === "ArrowLeft") go(1);
      else if (many && e.key === "ArrowRight") go(-1);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [go, many, onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[100] flex flex-col bg-black/95 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold sm:text-base" dir="auto">{title}</h2>
          {many && <p className="text-xs text-muted" dir="ltr">{index + 1} / {images.length}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="بستن" className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 transition hover:bg-white/20"><X className="size-5" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <ZoomStage key={images[index]} src={images[index]} alt={`${title} - تصویر ${index + 1}`} />
        {many && (
          <>
            <button type="button" onClick={() => go(1)} aria-label="تصویر بعدی" className="absolute end-3 top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/55 backdrop-blur-md transition hover:bg-gold hover:text-[#1a1204]"><ChevronLeft className="size-5" /></button>
            <button type="button" onClick={() => go(-1)} aria-label="تصویر قبلی" className="absolute start-3 top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/55 backdrop-blur-md transition hover:bg-gold hover:text-[#1a1204]"><ChevronRight className="size-5" /></button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function VehicleGallery({ images: imagesProp, brand, title }: { images: string[]; brand: string; title: string }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState(false);
  // تصاویر خارجی از دامنه‌ی خودمان سرو می‌شوند (نگاه کنید به @/lib/image-url)
  const images = imageList(imagesProp);
  const has = images.length > 0;
  const go = (d: number) => setI((x) => (x + d + images.length) % images.length);

  return (
    <div className="space-y-3">
      <div className="group relative aspect-[16/10] overflow-hidden rounded-3xl border border-line bg-surface">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={i} initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} className="absolute inset-0 touch-pan-y"
            drag={images.length > 1 ? "x" : false} dragDirectionLock dragSnapToOrigin dragElastic={0.2}
            onDragEnd={(_, info) => { if (info.offset.x > 60) go(1); else if (info.offset.x < -60) go(-1); }}
          >
            {has ? <img src={images[i]} alt={`${title} - تصویر ${i + 1}`} className="size-full object-cover" /> : <CarArt brand={brand} className="size-full" />}
          </motion.div>
        </AnimatePresence>
        {has && (
          <>
            <button onClick={() => setZoom(true)} aria-label="بزرگ‌نمایی" className="absolute end-3 top-3 z-10 grid size-10 place-items-center rounded-xl bg-black/50 backdrop-blur-md transition hover:bg-black/70"><Expand className="size-5" /></button>
            {images.length > 1 && (
              <>
                <button onClick={() => go(1)} aria-label="تصویر بعدی" className="absolute end-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 backdrop-blur-md transition hover:bg-gold hover:text-[#1a1204] md:opacity-0 md:group-hover:opacity-100"><ChevronLeft className="size-5" /></button>
                <button onClick={() => go(-1)} aria-label="تصویر قبلی" className="absolute start-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 backdrop-blur-md transition hover:bg-gold hover:text-[#1a1204] md:opacity-0 md:group-hover:opacity-100"><ChevronRight className="size-5" /></button>
                <span className="pointer-events-none absolute bottom-3 start-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs font-bold backdrop-blur-md" dir="ltr">{i + 1} / {images.length}</span>
              </>
            )}
          </>
        )}
      </div>
      {images.length > 1 && (
        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {images.map((src, idx) => (
            <button key={src + idx} onClick={() => setI(idx)} aria-label={`نمایش تصویر ${idx + 1}`} className={cn("relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition-all", idx === i ? "border-gold" : "border-transparent opacity-60 hover:opacity-100")}>
              <img src={src} alt={`${title} - تصویر ${idx + 1}`} className="size-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {zoom && has && <Lightbox images={images} index={i} title={title} onIndex={setI} onClose={() => setZoom(false)} />}
    </div>
  );
}
