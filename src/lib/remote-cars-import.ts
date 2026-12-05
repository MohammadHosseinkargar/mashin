import "server-only";

import { db } from "@/lib/db";
import { remoteCarsBase, remoteCarsToken, fetchAllRemoteCars } from "@/lib/remote-cars";
import type { VehicleInput } from "@/lib/types";

const SOURCE = "remote-cars-api";

type RemoteCar = Record<string, unknown>;

function num(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined) return 0;
  const n = Number(String(v).replace(/[,٬\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function carId(c: RemoteCar): string {
  if (c.id !== undefined && c.id !== null) return String(c.id);
  if (c.url) return String(c.url);
  if (c.link) return String(c.link);
  if (c.sourceUrl) return String(c.sourceUrl);
  return JSON.stringify(c).slice(0, 80);
}

function mapFuel(v: unknown): "petrol" | "diesel" | "electric" | "hybrid" {
  const s = str(v).toLowerCase();
  if (s.includes("electric") || s.includes("battery") || s.includes("برق")) return "electric";
  if (s.includes("diesel") || s.includes("دیزل")) return "diesel";
  if (s.includes("hybrid") || s.includes("هیبرید")) return "hybrid";
  return "petrol";
}

function mapTransmission(v: unknown): "manual" | "automatic" {
  const s = str(v).toLowerCase();
  if (s.includes("manual") || s === "mt") return "manual";
  return "automatic";
}

function engineCc(c: RemoteCar): number {
  const direct = num(c.engineCapacity ?? c.engineCc ?? c.engine_cc ?? c.engine);
  if (direct > 20) return Math.round(direct);
  if (direct > 0 && direct <= 20) return Math.round(direct * 1000);
  // try from title/specs
  const title = str(c.title);
  const m = /\b(\d{1,2}(?:\.\d+)?)\s*L\b/i.exec(title);
  if (m) {
    const liters = Number(m[1]);
    if (liters > 0) return Math.round(liters * 1000);
  }
  return 0;
}

function toVehicle(c: RemoteCar): VehicleInput {
  const brand = str(c.brand || c.make || c.manufacturer || c.car_make) || "Unknown";
  const modelRaw = str(c.model || c.car_model);
  const trim = str(c.trim);
  const model = trim ? `${modelRaw} ${trim}`.trim() : (modelRaw || str(c.title) || "Unknown");
  const yearRaw = num(c.year ?? c.modelYear ?? c.model_year ?? c.yearModel ?? c.car_year);
  const currentYear = new Date().getFullYear();
  const modelYear = yearRaw > 0 ? Math.min(currentYear + 2, Math.max(1950, Math.round(yearRaw))) : currentYear;
  const price = num(c.price ?? c.priceAed ?? c.price_aed ?? c.aedPrice ?? c.aed_price);
  const aedPrice = price > 0 ? price : 1;
  const mileageRaw = num(c.mileage ?? c.km ?? c.mileageKm ?? c.mileage_km);
  const mileage = Math.max(0, Math.round(mileageRaw));
  const fuelType = mapFuel(c.fuel ?? c.fuelType ?? c.fuel_type);
  const transmission = mapTransmission(c.transmission ?? c.gearbox ?? c.transmissionType ?? c.transmission_type);
  const imagesRaw = Array.isArray(c.images) ? c.images : (c.image ? [c.image] : []);
  const images = imagesRaw
    .map((x) => str(x))
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 12);
  const bodyType = str(c.bodyType ?? c.body_type ?? c.body);
  const color = str(c.color ?? c.exterior_color ?? c.exteriorColor);
  const location = str(c.location ?? c.place ?? c.city ?? c.address);
  const url = str(c.url ?? c.link ?? c.sourceUrl ?? c.source_url);
  const sold = Boolean(c.sold) || str(c.status).toLowerCase() === "sold";
  const status: VehicleInput["status"] = sold ? "unavailable" : "available";
  const seats = num(c.seats ?? c.capacity ?? c.seat_count ?? c.seatCount);
  const doors = num(c.doors ?? c.door_count ?? c.doorCount);
  const gcc = c.gcc ?? c.gccSpec ?? c.gcc_spec ?? c.regionalSpec ?? c.regional_spec;
  const phone = str(c.phone ?? c.phoneNormalized ?? c.phone_normalized);
  const mapUrl = str(c.map_url ?? c.mapUrl ?? c.map_url);

  const descriptionParts: string[] = [];
  if (str(c.description)) descriptionParts.push(str(c.description));
  else {
    descriptionParts.push(
      `${brand} ${model} مدل ${modelYear}${location ? ` از ${location} امارات` : ""}؛ کارکرد ${mileage.toLocaleString("en-US")} کیلومتر، ${fuelType === "electric" ? "برقی" : fuelType}، دندهٔ ${transmission === "automatic" ? "اتوماتیک" : "دستی"}${gcc ? "، اسپک GCC" : ""}${engineCc(c) ? `، حجم موتور ${engineCc(c)} سی‌سی` : ""}.`
    );
    if (bodyType) descriptionParts.push(`نوع بدنه: ${bodyType}.`);
    if (color) descriptionParts.push(`رنگ: ${color}.`);
    if (str(c.title)) descriptionParts.push(str(c.title));
    if (url) descriptionParts.push(`\nمنبع آگهی: ${url}`);
  }
  const description = descriptionParts.filter(Boolean).join("\n").slice(0, 5000);

  const specifications: Record<string, string | number | boolean> = {
    source: SOURCE,
    externalId: carId(c),
    sourceUrl: url,
    location,
    gccSpec: Boolean(gcc && (typeof gcc === "boolean" ? gcc : /gcc/i.test(str(gcc)))),
    currency: str(c.currency) || "AED",
    originalTitle: str(c.title),
    bodyType,
    color,
    doors,
    seats,
  };
  if (phone) specifications.phone = phone;
  if (mapUrl) specifications.mapUrl = mapUrl;
  if (c.updatedAt) specifications.updatedAt = str(c.updatedAt);

  const features: string[] = Array.isArray(c.features) ? c.features.map((x) => str(x)).filter(Boolean) : [];

  return {
    brand,
    model,
    modelYear,
    aedPrice,
    images,
    specifications,
    mileage,
    engineCapacity: engineCc(c),
    fuelType,
    transmission,
    features,
    description,
    status,
    isPublished: true,
  };
}

function needsUpdate(v: { brand: string; model: string; modelYear: number; aedPrice: number; mileage: number; engineCapacity: number; fuelType: string; transmission: string; status: string; description: string; images: string[]; features: string[]; specifications: Record<string, unknown> }, next: VehicleInput): boolean {
  return (
    v.brand !== next.brand ||
    v.model !== next.model ||
    v.modelYear !== next.modelYear ||
    v.aedPrice !== next.aedPrice ||
    v.mileage !== next.mileage ||
    v.engineCapacity !== next.engineCapacity ||
    v.fuelType !== next.fuelType ||
    v.transmission !== next.transmission ||
    v.status !== next.status ||
    v.description !== next.description ||
    JSON.stringify(v.images) !== JSON.stringify(next.images) ||
    JSON.stringify(v.features) !== JSON.stringify(next.features) ||
    JSON.stringify(v.specifications) !== JSON.stringify(next.specifications)
  );
}

export interface RemoteImportResult {
  created: number;
  updated: number;
  unchanged: number;
  total: number;
  dryRun: boolean;
}

export async function syncRemoteCars(options: { dryRun?: boolean } = {}): Promise<RemoteImportResult> {
  const dryRun = Boolean(options.dryRun);
  const cars = (await fetchAllRemoteCars()) as RemoteCar[];
  const externalIds = cars.map(carId);
  const existing = externalIds.length ? await db.listByExternalIds(externalIds) : [];
  const byExternal = new Map(existing.map((v) => [String(v.specifications.externalId ?? ""), v]));

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  const CHUNK = 4;
  for (let i = 0; i < cars.length; i += CHUNK) {
    await Promise.all(
      cars.slice(i, i + CHUNK).map(async (c) => {
        const data = toVehicle(c);
        const found = byExternal.get(carId(c)) ?? null;
        if (found) {
          if (needsUpdate(found as never, data)) {
            updated++;
            if (!dryRun) await db.updateVehicle(found.id, data);
          } else {
            unchanged++;
          }
        } else {
          created++;
          if (!dryRun) await db.createVehicle(data);
        }
      })
    );
  }

  return { created, updated, unchanged, total: cars.length, dryRun };
}