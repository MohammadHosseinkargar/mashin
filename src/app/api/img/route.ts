import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { NextResponse, type NextRequest } from "next/server";
import { DUBICARS_USER_AGENT } from "@/lib/dubicars";

/**
 * پروکسی تصاویر آگهی‌ها با کش دیسکی.
 * چرا: عکس‌ها قبلاً مستقیم از www.dubicars.com در مرورگر لود می‌شدند و برای بخشی
 * از کاربران (فیلترینگ/محدودیت شبکه) باز نمی‌شدند. حالا از دامنه‌ی خودمان سرو می‌شوند.
 * فقط میزبان‌های مجاز پذیرفته می‌شوند تا آدرس به پروکسی باز (SSRF) تبدیل نشود.
 */
export const dynamic = "force-dynamic";

const ALLOWED_HOSTS = new Set(["dubicars.com", "www.dubicars.com"]);
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const CACHE_DIR = process.env.IMAGE_CACHE_DIR || path.join(process.cwd(), ".data", "img-cache");
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};
const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Content-Type-Options": "nosniff",
};

function miss() {
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
}

/** اگر تصویر از مبدأ گرفته نشد، مرورگر شانس مستقیم‌رفتن به منبع را دارد. */
function fallback(target: URL) {
  return NextResponse.redirect(target, { status: 302, headers: { "Cache-Control": "no-store" } });
}

function fileFor(key: string, ext: string) {
  return path.join(/*turbopackIgnore: true*/ CACHE_DIR, `${key}.${ext}`);
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("u");
  if (!raw) return miss();

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return miss();
  }
  if (!/^https?:$/.test(target.protocol) || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) return miss();

  const key = createHash("sha1").update(target.toString()).digest("hex");

  for (const [mime, ext] of Object.entries(EXT)) {
    try {
      const buf = await fs.readFile(fileFor(key, ext));
      return new NextResponse(new Uint8Array(buf), { headers: { ...CACHE_HEADERS, "Content-Type": mime } });
    } catch {
      /* کش نشده؛ ادامه */
    }
  }

  try {
    const upstream = await fetch(target.toString(), {
      headers: {
        "User-Agent": DUBICARS_USER_AGENT,
        Referer: "https://www.dubicars.com/",
        Accept: "image/avif,image/webp,image/*,*/*;q=0.8",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const mime = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = EXT[mime];
    if (!upstream.ok || !ext) return fallback(target);

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) return fallback(target);

    try {
      await fs.mkdir(/*turbopackIgnore: true*/ CACHE_DIR, { recursive: true });
      await fs.writeFile(fileFor(key, ext), buf);
    } catch (err) {
      console.warn("[img] cache write failed:", err instanceof Error ? err.message : err);
    }

    return new NextResponse(new Uint8Array(buf), { headers: { ...CACHE_HEADERS, "Content-Type": mime } });
  } catch (err) {
    console.warn("[img] fetch failed:", target.toString(), err instanceof Error ? err.message : err);
    return fallback(target);
  }
}
