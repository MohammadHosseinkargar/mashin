import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/api";
import { proxyRemoteCars } from "@/lib/remote-cars";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await isAdmin(req))) return new Response(JSON.stringify({ success: false, error: "دسترسی غیرمجاز؛ لطفاً وارد شوید." }), { status: 401, headers: { "Content-Type": "application/json" } });
  return proxyRemoteCars(req, "/api/cars/count");
}
