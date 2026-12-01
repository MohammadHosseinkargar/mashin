import type { Metadata } from "next";
import { Reveal } from "@/components/motion";
import { TrackLookup } from "@/components/track-lookup";
import { SectionTitle } from "@/components/ui";

export const metadata: Metadata = {
  title: "استعلام وضعیت خودرو",
  description: "با وارد کردن ۶ رقم آخر شماره شاسی، وضعیت خودروی در حال واردات خود را پیگیری کنید.",
};

export default function VehicleStatusPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <Reveal>
        <SectionTitle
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
