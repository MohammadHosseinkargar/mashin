import { revalidatePath } from "next/cache";

/**
 * صفحات عمومی `/` و `/catalog/[id]` با ISR (revalidate = 30s) کش می‌شوند.
 * بعد از هر تغییر ادمین (خودرو، هزینه، نرخ، تنظیمات) باید کش HTML باطل شود،
 * وگرنه ویرایش تا ۳۰ ثانیه دیده نمی‌شود.
 *
 * `revalidatePath("/", "layout")` همهٔ صفحات زیر ریشه را باطل می‌کند و از
 * باطل‌کردن تک‌تک مسیرها امن‌تر است.
 */
export function revalidatePublicPages(): void {
  try {
    revalidatePath("/", "layout");
  } catch (err) {
    // در محیط‌هایی که خارج از چرخهٔ درخواست Next اجرا می‌شود (مثلاً تست) نباید خطا بدهد.
    console.warn("[cache] revalidatePath skipped:", err instanceof Error ? err.message : err);
  }
}
