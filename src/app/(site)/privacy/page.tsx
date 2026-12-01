import type { Metadata } from "next";
import { Reveal } from "@/components/motion";
import { SectionTitle } from "@/components/ui";
import { JsonLd, breadcrumbSchema } from "@/components/structured-data";
import { pageMetadata } from "@/lib/seo";
import { managedPageDefaults } from "@/lib/seo-defaults";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("/privacy", managedPageDefaults("/privacy")!);
}

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 sm:px-6 sm:pt-14">
      <JsonLd data={breadcrumbSchema([{ name: "خانه", path: "/" }, { name: "حریم خصوصی", path: "/privacy" }])} />
      <Reveal>
        <SectionTitle as="h1" eyebrow="حریم خصوصی" title="سیاست حریم خصوصی و شیوه‌ی جمع‌آوری آمار" text="توضیح می‌دهیم چه داده‌ای در سایت گاراژ جمع‌آوری می‌شود، آمار بازدید چگونه و بدون داده‌ی شخصی ثبت می‌شود و چگونه می‌توانید آن را محدود کنید." />
      </Reveal>
      <div className="space-y-4 text-sm leading-8 text-muted">
        <p>ما تنها داده‌های ضروری برای نمایش و بهبود سایت را جمع‌آوری می‌کنیم. آمار بازدید به‌صورت بی‌نام و بدون ثبت اطلاعات شخصی انجام می‌شود.</p>
        <p>شناسه‌های بازدیدکننده و جلسه تصادفی هستند و هیچ IP یا اطلاعات شناسایی‌کننده در دیتابیس ذخیره نمی‌شود.</p>
        <p>اگر Do Not Track یا Global Privacy Control را در مرورگر خود فعال کرده باشید، هیچ آماری ثبت نمی‌شود.</p>
        <p>برای پرسش درباره‌ی حریم خصوصی از طریق صفحه‌ی تماس با ما ارتباط بگیرید.</p>
      </div>
    </div>
  );
}