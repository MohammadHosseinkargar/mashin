"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

function newEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback UUID v4 for environments without crypto.randomUUID
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * ثبت بازدید صفحه‌ها در آمار داخلی سایت.
 * - فقط در بخش عمومی سایت فعال است (پنل مدیریت و API ثبت نمی‌شوند).
 * - به Do Not Track احترام می‌گذارد.
 * - هر بازدید یک شناسه‌ی یکتا دارد تا آمار تکراری ثبت نشود.
 */
export function AnalyticsTracker() {
  const pathname = usePathname();
  const lastSent = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin") || pathname.startsWith("/api")) return;
    if (typeof navigator === "undefined") return;
    if (navigator.doNotTrack === "1" || (window as unknown as { doNotTrack?: string }).doNotTrack === "1") return;

    const key = `${pathname}|${document.title}`;
    const now = Date.now();
    // محافظت از ثبت دوباره در همان مسیر (StrictMode/رندر مجدد)
    if (lastSent.current.key === key && now - lastSent.current.at < 2000) return;
    lastSent.current = { key, at: now };

    const timer = window.setTimeout(() => {
      const body = {
        eventId: newEventId(),
        path: pathname,
        title: document.title,
        referrer: document.referrer || "",
        search: window.location.search || "",
        isBot: navigator.webdriver === true,
      };
      fetch("/api/analytics/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => {});
    }, 400);

    return () => window.clearTimeout(timer);
  }, [pathname]);

  return null;
}