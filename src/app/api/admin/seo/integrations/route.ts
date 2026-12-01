import { z } from "zod";
import { db } from "@/lib/db";
import { ok, route } from "@/lib/api";
import { googleCredentialsAvailable, pageSpeedKeyAvailable } from "@/lib/google-api";

export const dynamic = "force-dynamic";

const settingsSchema = z
  .object({
    gscSiteUrl: z.string().trim().max(300).default(""),
    ga4PropertyId: z.string().trim().max(40).default(""),
    ga4MeasurementId: z.string().trim().max(40).default(""),
    pageSpeedUrl: z.string().trim().max(500).default(""),
  })
  .partial();

/** وضعیت اتصال بدون نمایش مقدار هیچ کلیدی (فقط وجود/نبود کلید) */
export const GET = route(
  async () => {
    const settings = await db.getSeoIntegrations();
    return ok({
      settings,
      credentials: {
        serviceAccount: googleCredentialsAvailable(),
        pageSpeedKey: pageSpeedKeyAvailable(),
        ga4MeasurementId: Boolean(settings.ga4MeasurementId || process.env.NEXT_PUBLIC_GA_ID),
      },
    });
  },
  { admin: true },
);

export const PUT = route(
  async (req) => {
    const patch = settingsSchema.parse(await req.json());
    return ok(await db.saveSeoIntegrations(patch));
  },
  { admin: true },
);
