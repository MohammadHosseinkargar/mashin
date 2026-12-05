import { z } from "zod";
import { db } from "@/lib/db";
import { fail, ok, route } from "@/lib/api";
import { MANAGED_PAGES } from "@/lib/seo-defaults";
import { resolveRange } from "@/lib/analytics";
import { revalidatePublicPages } from "@/lib/revalidate";

export const dynamic = "force-dynamic";

const pathField = z
  .string()
  .trim()
  .max(300)
  .regex(/^\/(?:[\w\-./]*)?$/, "مسیر صفحه باید با / شروع شود و فقط شامل حروف، عدد، - و / باشد");

const pageSchema = z.object({
  path: pathField,
  title: z.string().trim().max(120, "عنوان حداکثر ۱۲۰ نویسه است").default(""),
  description: z.string().trim().max(300, "توضیحات متا حداکثر ۳۰۰ نویسه است").default(""),
  keywords: z.string().trim().max(300).default(""),
  ogImage: z
    .string()
    .trim()
    .max(500)
    .default("")
    .refine((v) => v === "" || /^https?:\/\//i.test(v) || v.startsWith("/"), "آدرس تصویر باید کامل یا با / شروع شود"),
  canonical: z
    .string()
    .trim()
    .max(500)
    .default("")
    .refine((v) => v === "" || /^https?:\/\//i.test(v) || v.startsWith("/"), "آدرس canonical باید کامل یا با / شروع شود"),
  noindex: z.boolean().default(false),
});

function normalizePath(path: string): string {
  const clean = path.trim().split("#")[0].split("?")[0].replace(/\/+$/, "");
  return clean || "/";
}

export const GET = route(
  async () => {
    const [pages, recent] = await Promise.all([db.listSeoPages(), db.analyticsAggregate(resolveRange("30d"))]);
    const suggestions = recent.topPages.slice(0, 12).map((p) => ({ path: p.path, title: p.title, pageViews: p.pageViews }));
    return ok({ pages, managed: MANAGED_PAGES, suggestions });
  },
  { admin: true },
);

export const PUT = route(
  async (req) => {
    const input = pageSchema.parse(await req.json());
    const saved = await db.saveSeoPage({ ...input, path: normalizePath(input.path) });
    revalidatePublicPages();
    return ok(saved);
  },
  { admin: true },
);

export const DELETE = route(
  async (req) => {
    const path = normalizePath(req.nextUrl.searchParams.get("path") ?? "");
    if (!path) return fail("مسیر صفحه مشخص نیست.", 400);
    const removed = await db.deleteSeoPage(path);
    if (!removed) return fail("تنظیم اختصاصی برای این مسیر ذخیره نشده است.", 404);
    revalidatePublicPages();
    return ok({ path });
  },
  { admin: true },
);
