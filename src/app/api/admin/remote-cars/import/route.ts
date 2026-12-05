import { fail, ok, route } from "@/lib/api";
import { syncRemoteCars } from "@/lib/remote-cars-import";

export const maxDuration = 300;

export const POST = route(async (req) => {
  let body: { dryRun?: boolean } = {};
  try { body = await req.json(); } catch { body = {}; }
  try {
    const result = await syncRemoteCars({ dryRun: Boolean(body?.dryRun) });
    return ok(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "خطای ناشناخته";
    return fail(`واردسازی ماشین‌های API انجام نشد: ${msg}`, 502);
  }
}, { admin: true });