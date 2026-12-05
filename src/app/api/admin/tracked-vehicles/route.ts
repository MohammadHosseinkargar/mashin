import { db } from "@/lib/db";
import { fail, ok, route } from "@/lib/api";
import { trackedVehicleSchema } from "@/lib/validators";
import type { TrackedVehicleQuery } from "@/lib/types";

const intOr = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
const SORTS = ["row_asc", "row_desc", "newest", "oldest"] as const;

export const GET = route(async (req) => {
  const sp = req.nextUrl.searchParams;
  const sort = sp.get("sort");
  const query: TrackedVehicleQuery = {
    search: sp.get("search") ?? undefined,
    chassis: sp.get("chassis") ?? undefined,
    status: sp.get("status") ?? undefined,
    sort: (SORTS as readonly string[]).includes(sort ?? "") ? (sort as TrackedVehicleQuery["sort"]) : "row_asc",
    limit: intOr(sp.get("limit")) ?? 20,
    offset: intOr(sp.get("offset")) ?? 0,
  };
  return ok(await db.listTrackedVehicles(query));
}, { admin: true });

export const POST = route(async (req) => {
  const parsed = trackedVehicleSchema.parse(await req.json());
  const all = await db.listTrackedVehicles({ limit: 5000 });
  const duplicate = all.items.filter((v) => v.chassisSuffix === parsed.chassisSuffix);
  if (duplicate.length > 0) return fail("این شماره شاسی قبلاً برای خودروی دیگری ثبت شده است.", 409);

  const rowNumber = parsed.rowNumber ?? (await db.nextTrackedRow());
  const created = await db.createTrackedVehicle({ ...parsed, rowNumber });
  return ok(created, 201);
}, { admin: true });

export const dynamic = "force-dynamic";
