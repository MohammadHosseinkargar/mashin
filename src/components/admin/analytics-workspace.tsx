"use client";

import { useState } from "react";
import { Activity, FileSliders, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/format";
import { AnalyticsOverview } from "./analytics-overview";
import { SeoStatusPanel } from "./seo-status-panel";
import { SeoPagesPanel } from "./seo-pages-panel";

const TABS = [
  { id: "overview", label: "آمار بازدید", icon: Activity },
  { id: "seo", label: "وضعیت سئو", icon: ShieldCheck },
  { id: "pages", label: "مدیریت SEO صفحات", icon: FileSliders },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function AnalyticsWorkspace({ initialTab = "overview" }: { initialTab?: TabId }) {
  const [tab, setTab] = useState<TabId>(initialTab);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 rounded-2xl border border-line bg-surface-2/50 p-1.5">
        {TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              aria-pressed={active}
              className={cn(
                "flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:text-sm",
                active ? "bg-gold/14 text-gold shadow-[inset_0_0_0_1px_rgb(246_189_79/.25)]" : "text-muted hover:bg-white/4 hover:text-ink",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" && <AnalyticsOverview />}
      {tab === "seo" && <SeoStatusPanel />}
      {tab === "pages" && <SeoPagesPanel />}
    </div>
  );
}
