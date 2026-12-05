import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/api";
import { remoteCarsBase, remoteCarsToken } from "@/lib/remote-cars";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await isAdmin(req))) return new Response(JSON.stringify({ success: false, error: "دسترسی غیرمجاز" }), { status: 401, headers: { "Content-Type": "application/json" } });

  const base = remoteCarsBase();
  const token = remoteCarsToken();
  const url = `${base}/health`;

  const result: Record<string, unknown> = {
    base,
    url,
    tokenSet: !!token,
    tokenLength: token.length,
  };

  const start = Date.now();
  try {
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const elapsed = Date.now() - start;
    result.reachable = true;
    result.status = res.status;
    result.elapsedMs = elapsed;
    try { result.body = await res.json(); } catch { result.body = await res.text(); }
  } catch (err) {
    const elapsed = Date.now() - start;
    result.reachable = false;
    result.elapsedMs = elapsed;
    result.error = err instanceof Error ? err.message : String(err);
  }

  return Response.json(result);
}
