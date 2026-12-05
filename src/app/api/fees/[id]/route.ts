import { db } from "@/lib/db";
import { fail, ok, route, type IdCtx } from "@/lib/api";
import { revalidatePublicPages } from "@/lib/revalidate";
import { feePatchSchema } from "@/lib/validators";

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const { id } = await params;
  const fee = await db.updateFee(id, feePatchSchema.parse(await req.json()));
  if (!fee) return fail("هزینه پیدا نشد.", 404);
  revalidatePublicPages();
  return ok(fee);
}, { admin: true });

export const DELETE = route<IdCtx>(async (_req, { params }) => {
  const { id } = await params;
  const deleted = await db.deleteFee(id);
  if (!deleted) return fail("هزینه پیدا نشد.", 404);
  revalidatePublicPages();
  return ok({ id });
}, { admin: true });
