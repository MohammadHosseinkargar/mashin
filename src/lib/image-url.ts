/**
 * آدرس تصاویر خارجی (دوبیکارز) برای نمایش در مرورگر به مسیر داخلی خودمان تبدیل می‌شود.
 * علت: مرورگر کاربر باید مستقیم به www.dubicars.com وصل می‌شد و برای خیلی از کاربران
 * این دامنه باز نمی‌شد؛ در نتیجه عکس خودروها لود نمی‌شد.
 * مسیر `/api/img` خودش تصویر را می‌گیرد و کش می‌کند.
 */
const PROXIED_HOSTS = new Set(["dubicars.com", "www.dubicars.com"]);

export function imageSrc(src: string | null | undefined): string | undefined {
  if (!src) return undefined;
  if (src.startsWith("/")) return src;
  try {
    const url = new URL(src);
    if (url.protocol !== "https:" && url.protocol !== "http:") return src;
    if (!PROXIED_HOSTS.has(url.hostname.toLowerCase())) return src;
    return `/api/img?u=${encodeURIComponent(src)}`;
  } catch {
    return src;
  }
}

export function imageList(images: string[] | null | undefined): string[] {
  return (images ?? []).map((s) => imageSrc(s) ?? s);
}
