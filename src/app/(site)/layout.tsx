import type { Metadata } from "next";
import { SiteShell } from "@/components/site-shell";
import { SiteFooter } from "@/components/site-footer";
import { RateProvider } from "@/components/live-price";
import { AnalyticsTracker } from "@/components/analytics-tracker";
import { JsonLd, organizationSchema, websiteSchema } from "@/components/structured-data";
import { db } from "@/lib/db";

export const metadata: Metadata = {
  title: "گاراژ | واردات خودرو از امارات، از چابهار تا سراسر ایران",
  description: "خرید و واردات خودرو از امارات با قیمت نهایی شفاف، محاسبه‌ی لحظه‌ای هزینه‌ها و پشتیبانی کامل تا ترخیص؛ از مجموعه‌ی گاراژ.",
};

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [s, rate] = await Promise.all([db.getSettings(), db.getRate()]);
  return (
    <RateProvider initial={{ rate: rate.rate, lastUpdated: rate.lastUpdated }}>
      <JsonLd data={[organizationSchema(s), websiteSchema()]} />
      <SiteShell title={s.siteTitle} whatsapp={s.whatsappNumber ? { number: s.whatsappNumber, message: s.whatsappMessage } : undefined}>
        {children}
        <SiteFooter settings={s} />
      </SiteShell>
      <AnalyticsTracker />
    </RateProvider>
  );
}
