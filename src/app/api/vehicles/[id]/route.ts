import { db } from "@/lib/db";
import { fail, isAdmin, ok, route, type IdCtx } from "@/lib/api";
import { revalidatePublicPages } from "@/lib/revalidate";
import { vehiclePatchSchema } from "@/lib/validators";

export const GET = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  // بازدیدکننده فقط خودروی منتشرشده با قیمت سالم را می‌بیند؛ مدیر همه را (برای اصلاح)
  const v = (await isAdmin(req)) ? await db.getVehicle(id) : await db.getPublicVehicle(id);
  if (!v) return fail("خودرو پیدا نشد.", 404);
  return ok(v);
});

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const patch = vehiclePatchSchema.parse(await req.json());
  const v = await db.updateVehicle(id, patch);
  if (!v) return fail("خودرو پیدا نشد.", 404);
  revalidatePublicPages();
  return ok(v);
}, { admin: true });

export const DELETE = route<IdCtx>(async (_req, { params }) => {
  const { id } = await params;
  const deleted = await db.deleteVehicle(id);
  if (!deleted) return fail("خودرو پیدا نشد.", 404);
  revalidatePublicPages();
  return ok({ id });
}, { admin: true });
