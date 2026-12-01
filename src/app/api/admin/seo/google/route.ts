import { db } from "@/lib/db";
import { ok, route } from "@/lib/api";
import {
  fetchGa4Realtime,
  fetchIndexStatus,
  fetchPageSpeed,
  fetchSearchConsole,
  googleCredentialsAvailable,
  pageSpeedKeyAvailable,
  type Ga4Realtime,
  type GscData,
  type IndexStatusSample,
  type PageSpeedResult,
} from "@/lib/google-api";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface Section<T> {
  configured: boolean;
  connected: boolean;
  error: string | null;
  data: T | null;
}

const section = <T,>(): Section<T> => ({ configured: false, connected: false, error: null, data: null });

const SETUP_STEPS = [
  "یک Service Account در Google Cloud بسازید و APIهای Search Console API و Google Analytics Data API را فعال کنید.",
  "کلید JSON حساب سرویس را در متغیر محیطی سرور GOOGLE_SERVICE_ACCOUNT_JSON قرار دهید (بدون آن هیچ داده‌ای دریافت نمی‌شود).",
  "ایمیل حساب سرویس را در Search Console → Settings → Users and permissions با نقش Full اضافه کنید.",
  "همان ایمیل را در Google Analytics → Admin → Property access management اضافه کنید.",
  "آدرس دقیق property در Search Console و شناسه‌ی عددی property در GA4 را در فرم تنظیمات همین صفحه ذخیره کنید.",
];

export const GET = route(
  async (req) => {
    const settings = await db.getSeoIntegrations();
    const days = Number(req.nextUrl.searchParams.get("days")) || 28;

    const siteUrl = settings.gscSiteUrl.trim() || process.env.GSC_SITE_URL?.trim() || "";
    const propertyId = settings.ga4PropertyId.trim() || process.env.GA4_PROPERTY_ID?.trim() || "";
    const psiUrl = settings.pageSpeedUrl.trim() || process.env.NEXT_PUBLIC_SITE_URL || SITE_URL;
    const serviceAccount = googleCredentialsAvailable();
    const psiKey = pageSpeedKeyAvailable();

    const gsc: Section<GscData> & { index: IndexStatusSample | null } = { ...section<GscData>(), index: null };
    const ga4: Section<Ga4Realtime> = section<Ga4Realtime>();
    const psi: Section<PageSpeedResult> = section<PageSpeedResult>();

    gsc.configured = Boolean(siteUrl);
    ga4.configured = Boolean(propertyId);
    psi.configured = psiKey;

    const tasks: Promise<void>[] = [];

    if (siteUrl && serviceAccount) {
      tasks.push(
        fetchSearchConsole(siteUrl, days)
          .then(async (data) => {
            gsc.connected = true;
            gsc.data = data;
            try {
              const { items } = await db.listVehicles({ publishedOnly: true, limit: 5, sort: "newest" });
              const urls = [`${SITE_URL}/`, `${SITE_URL}/catalog`, ...items.map((v) => `${SITE_URL}/catalog/${v.id}`)];
              gsc.index = await fetchIndexStatus(siteUrl, urls);
            } catch {
              gsc.index = null;
            }
          })
          .catch((error: unknown) => {
            gsc.error = error instanceof Error ? error.message : "خطای نامشخص در Search Console";
          }),
      );
    } else if (siteUrl) {
      gsc.error = "کلید حساب سرویس گوگل (GOOGLE_SERVICE_ACCOUNT_JSON) روی سرور تنظیم نشده است.";
    }

    if (propertyId && serviceAccount) {
      tasks.push(
        fetchGa4Realtime(propertyId)
          .then((data) => {
            ga4.connected = true;
            ga4.data = data;
          })
          .catch((error: unknown) => {
            ga4.error = error instanceof Error ? error.message : "خطای نامشخص در GA4";
          }),
      );
    } else if (propertyId) {
      ga4.error = "کلید حساب سرویس گوگل (GOOGLE_SERVICE_ACCOUNT_JSON) روی سرور تنظیم نشده است.";
    }

    if (psiKey) {
      tasks.push(
        fetchPageSpeed(psiUrl, "mobile")
          .then((data) => {
            psi.connected = true;
            psi.data = data;
          })
          .catch((error: unknown) => {
            psi.error = error instanceof Error ? error.message : "خطای نامشخص در PageSpeed Insights";
          }),
      );
    }

    await Promise.all(tasks);

    return ok({
      settings,
      credentials: { serviceAccount, pageSpeedKey: psiKey },
      setupSteps: SETUP_STEPS,
      gsc,
      ga4,
      psi,
      measuredAt: new Date().toISOString(),
    });
  },
  { admin: true },
);
