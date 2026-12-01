import type { Metadata } from "next";
import { Reveal } from "@/components/motion";
import { TrackLookup } from "@/components/track-lookup";
import { SectionTitle } from "@/components/ui";
import { JsonLd, breadcrumbSchema } from "@/components/structured-data";
import { pageMetadata } from "@/lib/seo";
import { managedPageDefaults } from "@/lib/seo-defaults";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("/vehicle-status", managedPageDefaults("/vehicle-status")!);
}

export default function VehicleStatusPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <JsonLd data={breadcrumbSchema([{ name: "خانه", path: "/" }, { name: "استعلام وضعیت خودرو", path: "/vehicle-status" }])} />
      <Reveal>
                <SectionTitle as="h1"
           center
          eyebrow="پیگیری واردات"
          title="استعلام وضعیت خودرو"
          text="۶ رقم آخر شماره شاسی خودروی خود را وارد کنید تا وضعیت به‌روز آن را ببینید."
        />
      </Reveal>
      <TrackLookup />
    </div>
  );
}
