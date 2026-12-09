import type { Metadata } from "next";
import { Reveal } from "@/components/motion";
import { SectionTitle } from "@/components/ui";
import { TransportRequestForm } from "@/components/transport-request-form";
import { JsonLd, breadcrumbSchema } from "@/components/structured-data";
import { pageMetadata } from "@/lib/seo";
import { db } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("/transport-request", {
    title: "درخواست حمل خودرو از دبی",
    description: "فرم درخواست حمل خودرو از دبی به مناطق آزاد ایران؛ مدل خودرو، سال ساخت، وضعیت و شهر تحویل را وارد کنید.",
    keywords: "درخواست حمل خودرو از دبی، حمل خودرو امارات، مناطق آزاد",
  });
}

export const dynamic = "force-dynamic";

export default async function TransportRequestPage() {
  const s = await db.getSettings();
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 sm:px-6 sm:pt-14">
      <JsonLd data={breadcrumbSchema([{ name: "خانه", path: "/" }, { name: "درخواست حمل از دبی", path: "/transport-request" }])} />
      <Reveal>
        <SectionTitle as="h1" eyebrow="حمل از دبی" title="درخواست حمل خودرو از دبی" text="اطلاعات خودرو و مالک را وارد کنید؛ کرایه بر اساس شهر تحویل محاسبه می‌شود." />
      </Reveal>
      <Reveal>
        <div className="card-surface rounded-3xl p-6 sm:p-8">
          <TransportRequestForm whatsappNumber={s.whatsappNumber} />
        </div>
      </Reveal>
    </div>
  );
}