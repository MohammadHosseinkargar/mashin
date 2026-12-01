import { db } from "@/lib/db";
import { ok, route } from "@/lib/api";
import { resolveRange } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export const GET = route(
  async (req) => {
    const sp = req.nextUrl.searchParams;
    const range = resolveRange(sp.get("range"), sp.get("from"), sp.get("to"));
    const aggregate = await db.analyticsAggregate(range);
    return ok({ ...aggregate, range });
  },
  { admin: true },
);
