"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/format";

/**
 * متن بلند را در حالت بسته فقط چند خط نشان می‌دهد و اگر واقعاً از آن خط‌ها
 * بیشتر بود، دکمهٔ «بیشتر» را وسط زیر متن نمایش می‌دهد تا کاربر در صورت
 * تمایل کل توضیحات را بخواند.
 */
export function ExpandableText({ text, className, lines = 4 }: { text: string; className?: string; lines?: number }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, text, lines]);

  return (
    <div className="space-y-3">
      <p
        ref={ref}
        className={cn("whitespace-pre-line leading-9 text-muted", className)}
        style={expanded ? undefined : { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}
      >
        {text}
      </p>
      {(overflows || expanded) && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-3 px-4 py-1.5 text-xs font-bold text-gold transition-all duration-300 hover:border-gold/60 hover:bg-white/5"
          >
            {expanded ? "بستن" : "بیشتر"}
            <ChevronDown className={cn("size-4 transition-transform duration-300", expanded && "rotate-180")} />
          </button>
        </div>
      )}
    </div>
  );
}
