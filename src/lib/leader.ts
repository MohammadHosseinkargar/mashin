import "server-only";
import { Client } from "pg";

/**
 * انتخاب «رهبر» بین چند instance با قفل مشورتی Postgres.
 *
 * چرا: کارهای پس‌زمینه (همگام‌سازی خودروها، تازه‌سازی نرخ) داخل خودِ پردازش
 * Next اجرا می‌شوند. با چند instance، همهٔ آن‌ها هم‌زمان همگام‌سازی می‌کردند
 * و روی فید بیرونی و دیتابیس فشار می‌آوردند (و امکان رکورد تکراری می‌دادند).
 *
 * قفل `pg_try_advisory_lock` یک قفل سطح‌نشست است: تا وقتی اتصال زنده است
 * نگه داشته می‌شود و با بسته‌شدن اتصال (crash/ری‌استارت) خودکار آزاد می‌شود.
 * هر instance هر ۲۰ ثانیه تلاش می‌کند؛ اگر رهبر از دست رفت، دیگری جایش را می‌گیرد.
 * بدون DATABASE_URL (حالت JSON) همیشه رهبر است، چون فقط یک پردازش وجود دارد.
 */

const LOCK_KEYS: Record<string, number> = {
  "garage:jobs": 728_913_001,
};

const WATCHDOG_MS = 20_000;
const PING_MS = 30_000;

/**
 * وضعیت در globalThis نگه داشته می‌شود چون instrumentation و route handler ها
 * در Next دو گرافِ ماژول جدا هستند (در یک پردازش، ولی دو نسخه از این ماژول).
 * بدون این، /api/health همیشه null نشان می‌داد.
 */
const g = globalThis as unknown as {
  __jobsLeaderState?: { started: boolean; leader: boolean; lastAttemptAt: number };
};

export interface LeaderStatus {
  /** آیا رهبری آغاز شده است (در حالت بدون دیتابیس یا dev) */
  started: boolean;
  leader: boolean;
  /** زمان آخرین تلاش برای گرفتن قفل (ms) */
  lastAttemptAt: number;
}

export interface LeaderLock {
  start(): void;
  stop(): Promise<void>;
  isLeader(): boolean;
  tryAcquire(): Promise<boolean>;
  status(): LeaderStatus;
}

export function createLeaderLock(name = "garage:jobs"): LeaderLock {
  const hasDb = Boolean(process.env.DATABASE_URL);
  const key = LOCK_KEYS[name] ?? 728_913_001;

  let client: Client | null = null;
  let held = false;
  let started = false;
  let lastAttemptAt = 0;
  let connecting: Promise<boolean> | null = null;
  let watchdog: ReturnType<typeof setInterval> | null = null;
  let lastPingAt = 0;

  const log = (message: string) => console.log(`[jobs:leader] ${message}`);

  function publish(): void {
    g.__jobsLeaderState = { started, leader: held, lastAttemptAt };
  }

  function release(): void {
    held = false;
    const c = client;
    client = null;
    if (c) c.end().catch(() => {});
    publish();
  }

  async function acquire(): Promise<boolean> {
    if (!hasDb) {
      held = true;
      publish();
      return true;
    }
    if (held) return true;
    if (connecting) return connecting;

    connecting = (async () => {
      lastAttemptAt = Date.now();
      try {
        const c = new Client({
          connectionString: process.env.DATABASE_URL,
          application_name: `garage-jobs-leader-${process.pid}`,
          statement_timeout: 5_000,
          query_timeout: 8_000,
        });
        c.on("error", (err) => {
          console.warn("[jobs:leader] connection error, leadership released:", err.message);
          held = false;
          client = null;
        });
        c.on("end", () => {
          held = false;
          if (client === c) client = null;
        });
        await c.connect();
        const res = await c.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [key]);
        const got = res.rows[0]?.ok === true;
        if (got) {
          client = c;
          held = true;
          lastPingAt = Date.now();
          log(`this instance is now the background-jobs leader (pid ${process.pid}).`);
        } else {
          await c.end().catch(() => {});
        }
        return got;
      } catch (err) {
        console.warn("[jobs:leader] acquire failed:", err instanceof Error ? err.message : err);
        return false;
      } finally {
        connecting = null;
        publish();
      }
    })();

    return connecting;
  }

  async function tick(): Promise<void> {
    if (!hasDb) return;
    if (!held) {
      await acquire();
      return;
    }
    // زنده نگه‌داشتن اتصال قفل؛ اگر قطع شود، قفل آزاد شده و دوباره تلاش می‌کنیم.
    if (Date.now() - lastPingAt < PING_MS) return;
    lastPingAt = Date.now();
    try {
      await client?.query("SELECT 1");
    } catch (err) {
      console.warn("[jobs:leader] lock connection lost:", err instanceof Error ? err.message : err);
      release();
      await acquire();
    }
  }

  return {
    start() {
      if (started) return;
      started = true;
      if (!hasDb) {
        held = true;
        log("no DATABASE_URL; single-process mode, this instance runs the jobs.");
        publish();
        return;
      }
      publish();
      void acquire();
      watchdog = setInterval(() => void tick(), WATCHDOG_MS);
      watchdog.unref?.();
    },
    async stop() {
      if (watchdog) clearInterval(watchdog);
      watchdog = null;
      started = false;
      release();
    },
    isLeader: () => held,
    tryAcquire: acquire,
    status: () => g.__jobsLeaderState ?? { started, leader: held, lastAttemptAt },
  };
}

/** قفل مشترک کارهای پس‌زمینه؛ در health check هم خوانده می‌شود. */
export const jobsLeader = createLeaderLock("garage:jobs");
