import { ok, route } from "@/lib/api";
import { getSeoAudit } from "@/lib/seo-audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = route(
  async (req) => {
    const origin = (process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin).replace(/\/+$/, "");
    const force = req.nextUrl.searchParams.get("refresh") === "1";
    const audit = await getSeoAudit(origin, { force });
    return ok(audit);
  },
  { admin: true },
);
