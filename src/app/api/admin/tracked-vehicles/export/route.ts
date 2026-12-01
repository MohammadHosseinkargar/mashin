import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { route } from "@/lib/api";
import { db } from "@/lib/db";
import { formatDateNumeric, TRACK_STATUS_LABEL } from "@/lib/format";
import type { TrackedVehicleQuery } from "@/lib/types";

const SORTS = ["row_asc", "row_desc", "newest", "oldest"] as const;

const GOLD = "FFF6BD4F";
const HEADER_BG = "FF131A29";
const ZEBRA = "FFF6F8FC";

export const GET = route(async (req) => {
  const sp = req.nextUrl.searchParams;
  const sort = sp.get("sort");
  const query: TrackedVehicleQuery = {
    search: sp.get("search") ?? undefined,
    chassis: sp.get("chassis") ?? undefined,
    status: sp.get("status") ?? undefined,
    sort: (SORTS as readonly string[]).includes(sort ?? "") ? (sort as TrackedVehicleQuery["sort"]) : "row_asc",
    limit: 5000,
    offset: 0,
  };
  const { items, total } = await db.listTrackedVehicles(query);
  const title = sp.get("all") === "1" ? "گزارش کامل خودروها" : "گزارش خودروهای فیلترشده";

  const wb = new ExcelJS.Workbook();
  wb.creator = "گاراژ";
  wb.created = new Date();

  const ws = wb.addWorksheet("خودروها", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 2, showGridLines: false }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });

  const headers = [
    { header: "ردیف", width: 8, align: "center" as const },
    { header: "نام ماشین", width: 32, align: "right" as const },
    { header: "۶ رقم آخر شاسی", width: 18, align: "center" as const },
    { header: "نام مالک", width: 26, align: "right" as const },
    { header: "شماره تماس", width: 18, align: "center" as const },
    { header: "وضعیت", width: 16, align: "center" as const },
    { header: "تاریخ ثبت", width: 14, align: "center" as const },
  ];
  headers.forEach((h, i) => { ws.getColumn(i + 1).width = h.width; });

  // ردیف عنوان
  ws.mergeCells(1, 1, 1, headers.length);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${title} — ${formatDateNumeric(new Date().toISOString())}`;
  titleCell.font = { name: "Tahoma", size: 14, bold: true, color: { argb: HEADER_BG } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GOLD } };
  ws.getRow(1).height = 30;

  // ردیف سرستون‌ها
  const headerRow = ws.getRow(2);
  headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h.header;
    cell.font = { name: "Tahoma", size: 11, bold: true, color: { argb: "FFEEF2FA" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_BG } };
    cell.border = { bottom: { style: "thin", color: { argb: GOLD } } };
  });
  headerRow.height = 26;

  const border = {
    top: { style: "thin" as const, color: { argb: "FFDDE2EC" } },
    left: { style: "thin" as const, color: { argb: "FFDDE2EC" } },
    bottom: { style: "thin" as const, color: { argb: "FFDDE2EC" } },
    right: { style: "thin" as const, color: { argb: "FFDDE2EC" } },
  };

  items.forEach((v, i) => {
    const row = ws.getRow(i + 3);
    const values: Array<string | number> = [
      v.rowNumber,
      v.carName,
      v.chassisSuffix,
      v.ownerName,
      v.ownerPhone,
      TRACK_STATUS_LABEL[v.status] ?? v.status,
      formatDateNumeric(v.createdAt),
    ];
    values.forEach((value, c) => {
      const cell = row.getCell(c + 1);
      cell.value = value;
      cell.font = { name: "Tahoma", size: 10.5, color: { argb: "FF1A1204" } };
      cell.alignment = { horizontal: headers[c].align, vertical: "middle" };
      cell.border = border;
      if (i % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA } };
    });
    row.height = 22;
  });

  // فیلتر و محدوده‌ی چاپ روی سرستون‌ها
  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: Math.max(2, 2 + items.length), column: headers.length } };

  const buffer = await wb.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="tracked-vehicles-${stamp}.xlsx"`,
      "Cache-Control": "no-store",
      "X-Total-Count": String(total),
    },
  });
}, { admin: true });

export const dynamic = "force-dynamic";
