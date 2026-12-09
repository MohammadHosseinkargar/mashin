import "server-only";

/** مقدار specifications.source برای خودروهای API سرور راه دور */
export const REMOTE_CARS_SOURCE = "remote-cars-api";

/**
 * فقط خودروهای API سرور راه دور مجاز هستند.
 * با true بودن این پرچم، همگام‌سازی Dubicars/Apify و ورودی collector وارد نمی‌شوند
 * و خودروهای این منابع از کاتالوگ عمومی پنهان می‌شوند.
 */
export const ONLY_REMOTE_CARS_SOURCE = true;

/** منابعی که دیگر وارد نمی‌شوند؛ خودروهایشان از کاتالوگ پنهان می‌شود. */
export const BLOCKED_LISTING_SOURCES: readonly string[] = ["dubicars"];

export const LISTING_SOURCE_DISABLED_MESSAGE =
  "دریافت آگهی از Dubicars/Apify خاموش است؛ فقط ماشین‌های API سرور راه دور وارد می‌شوند.";
