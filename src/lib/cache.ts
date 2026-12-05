/**
 * کش درون‌حافظه‌ای با TTL و «درخواست‌های هم‌زمان یکسان» (single-flight).
 *
 * چرا: داده‌های پرتکرار و کم‌تغییر (نرخ ارز، هزینه‌ها، تنظیمات، برندها، آمار)
 * در هر بازدید چند بار از دیتابیس خوانده می‌شدند و صفحات عمومی روزی هزاران
 * کوئری اضافی تولید می‌کردند. با این کش، هر مقدار حداکثر یک بار در بازهٔ TTL
 * خوانده می‌شود و درخواست‌های هم‌زمانِ هنگام انقضا، یک کوئری مشترک می‌زنند.
 *
 * این کش per-process است؛ بعد از هر نوشتن، همان instance بلافاصله آن را باطل
 * می‌کند و بقیهٔ instanceها حداکثر تا پایان TTL مقدار قدیمی را می‌بینند
 * (TTLها کوتاه‌اند تا این تأخیر قابل قبول بماند).
 */
type Entry = {
  /** زمان انقضا (ms) */
  expires: number;
  value?: unknown;
  promise?: Promise<unknown>;
};

const MAX_ENTRIES = 1000;
const store = new Map<string, Entry>();

function prune(now: number) {
  if (store.size <= MAX_ENTRIES) return;
  for (const [key, entry] of store) {
    if (!entry.promise && entry.expires <= now) store.delete(key);
    if (store.size <= MAX_ENTRIES / 2) return;
  }
}

/** مقدار کش‌شده را برمی‌گرداند یا با fn می‌سازد و کش می‌کند. */
export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as Entry | undefined;
  if (hit) {
    if (hit.promise) return hit.promise as Promise<T>;
    if (hit.expires > now) return Promise.resolve(hit.value as T);
  }

  const promise = fn()
    .then((value) => {
      store.set(key, { expires: Date.now() + ttlMs, value });
      return value;
    })
    .catch((error) => {
      // خطا کش نمی‌شود تا درخواست بعدی دوباره تلاش کند.
      if (store.get(key)?.promise === promise) store.delete(key);
      throw error;
    });

  store.set(key, { expires: now + ttlMs, promise });
  prune(now);
  return promise;
}

/** باطل‌کردن همهٔ کلیدهایی که با پیشوند شروع می‌شوند. */
export function invalidate(prefix: string): void {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

/** فقط برای تست/دیباگ: تعداد کلیدهای کش‌شده */
export function cacheSize(): number {
  return store.size;
}
