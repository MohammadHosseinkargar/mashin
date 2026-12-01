import { PageHeader } from "@/components/admin-shell";
import { AnalyticsWorkspace } from "@/components/admin/analytics-workspace";

export const metadata = { title: "آمار و تحلیل سایت" };
export const dynamic = "force-dynamic";

export default function AnalyticsPage() {
  return (
    <>
      <PageHeader
        title="آمار و تحلیل سایت"
        text="بازدیدهای واقعی سایت، کاربران آنلاین، منابع ورود، وضعیت سئو و مدیریت متادیتای صفحه‌ها در یک‌جا."
      />
      <AnalyticsWorkspace />
    </>
  );
}
