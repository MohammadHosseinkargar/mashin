import { db } from "@/lib/db";
import { ok, route } from "@/lib/api";
import { revalidatePublicPages } from "@/lib/revalidate";
import { settingsSchema } from "@/lib/validators";

export const GET = route(async () => ok(await db.getSettings()));

export const PUT = route(async (req) => {
  const settings = await db.saveSettings(settingsSchema.parse(await req.json()));
  revalidatePublicPages();
  return ok(settings);
}, { admin: true });
