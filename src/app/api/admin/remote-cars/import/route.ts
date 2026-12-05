import { fail, ok, route } from "@/lib/api";
import { syncRemoteCars } from "@/lib/remote-cars-import";
import { revalidatePublicPages } from "@/lib/revalidate";

export const maxDuration = 300;

export const POST = route(async (req) => {
  let body: { dryRun?: boolean } = {};
  try { body = await req.json(); } catch { body = {}; }
  try {
    const result = await syncRemoteCars({ dryRun: Boolean(body?.dryRun) });
    if (!result.dryRun && (result.created > 0 || result.updated > 0)) revalidatePublicPages();
    return ok(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "خطای ناشناخته";
    return fail(`واردسازی ماشین‌های API انجام نشد: ${msg}`, 502);
  }
}, { admin: true });