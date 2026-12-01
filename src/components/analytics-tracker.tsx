"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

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
        eventId: crypto.randomUUID(),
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
