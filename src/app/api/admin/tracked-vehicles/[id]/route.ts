import { db } from "@/lib/db";
import { fail, ok, route, type IdCtx } from "@/lib/api";
import { trackedVehiclePatchSchema } from "@/lib/validators";

export const PATCH = route<IdCtx>(async (req, ctx) => {
  const { id } = await ctx.params;
  const patch = trackedVehiclePatchSchema.parse(await req.json());

  const current = await db.getTrackedVehicle(id);
  if (!current) return fail("خودرو یافت نشد.", 404);

  if (patch.chassisSuffix && patch.chassisSuffix !== current.chassisSuffix) {
    const all = await db.listTrackedVehicles({ limit: 5000 });
    const duplicate = all.items.filter((v) => v.chassisSuffix === patch.chassisSuffix && v.id !== id);
    if (duplicate.length > 0) return fail("این شماره شاسی قبلاً برای خودروی دیگری ثبت شده است.", 409);
  }

  const updated = await db.updateTrackedVehicle(id, patch);
  if (!updated) return fail("خودرو یافت نشد.", 404);
  return ok(updated);
}, { admin: true });

export const DELETE = route<IdCtx>(async (_req, ctx) => {
  const { id } = await ctx.params;
  const removed = await db.deleteTrackedVehicle(id);
  if (!removed) return fail("خودرو یافت نشد.", 404);
  return ok({ id });
}, { admin: true });

export const dynamic = "force-dynamic";
