export type FuelType = "petrol" | "diesel" | "electric" | "hybrid";
export type Transmission = "manual" | "automatic";
export type VehicleStatus = "available" | "order" | "unavailable";
export type FeeType = "fixed" | "percentage";
export type FeeCurrency = "AED" | "Toman" | "Rial";
export type RequestStatus = "pending" | "contacted" | "converted";

export interface Vehicle {
  id: string;
  brand: string;
  model: string;
  modelYear: number;
  aedPrice: number;
  images: string[];
  specifications: Record<string, string | number | boolean>;
  mileage: number;
  engineCapacity: number;
  fuelType: FuelType;
  transmission: Transmission;
  features: string[];
  description: string;
  status: VehicleStatus;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}
export type VehicleInput = Omit<Vehicle, "id" | "createdAt" | "updatedAt">;

export interface ExchangeRate {
  rate: number; // تومان به ازای هر ۱ درهم
  source: string;
  isManual: boolean;
  lastUpdated: string;
}

export interface ImportFee {
  id: string;
  name: string;
  type: FeeType;
  value: number;
  currency: FeeCurrency;
  isEnabled: boolean;
  description: string;
  createdAt: string;
}
export type ImportFeeInput = Omit<ImportFee, "id" | "createdAt">;

export interface ConsultationRequest {
  id: string;
  name: string;
  phone: string;
  vehicleId: string | null;
  vehicleTitle: string | null;
  /** لینک آگهی اصلی در دبی (در صورت وجود) */
  vehicleSourceUrl: string | null;
  message: string;
  status: RequestStatus;
  submittedAt: string;
}
export type ConsultationInput = Pick<ConsultationRequest, "name" | "phone" | "message"> & {
  vehicleId?: string | null;
};

export interface SiteSettings {
  siteTitle: string;
  siteDescription: string;
  whatsappNumber: string;
  whatsappMessage: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  updatedAt: string;
}

export interface ImportSettings {
  enabled: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  /** شماره‌ی صفحه‌ای که دسته‌ی بعد از آن ادامه می‌دهد (چرخه‌ی کامل همه‌ی صفحه‌ها) */
  cursorPage: number;
  /** تعداد کل صفحه‌های نتایج؛ ۰ یعنی نامشخص */
  totalPages: number;
  /** مجموع نتایج جست‌وجو در Dubicars؛ ۰ یعنی نامشخص */
  totalResults: number;
  /** خطاهای پیاپی مسدودسازی روی صفحه‌ی جاری (جلوگیری از گیر کردن cursor) */
  cursorFails: number;
  totalImported: number;
  totalUpdated: number;
  /** تعداد آگهی درخواستی از Actor Apify در هر اجرای دستی (هر آگهی هزینه دارد) */
  apifyMaxCount: number;
  /** شماره‌ی آگهی بعدی در فهرست Apify (۱ مبنا)؛ هر اجرا خودکار جلو می‌رود */
  apifyFrom: number;
  /** بالاترین شماره‌ای که از فهرست Apify پوشش داده شده */
  apifyCoveredTo: number;
  /** کل آگهی‌های فهرست Apify؛ ۰ یعنی نامشخص (با رسیدن به انتهای فهرست پر می‌شود) */
  apifyFullTotal: number;
  /** یک‌بار تا انتهای فهرست رفته‌ایم؛ اجرای بعدی فقط برای تغییرات است */
  apifyCycleDone: boolean;
  /** توکن Apify قابل‌تغییر از پنل؛ فقط سمت سرور خوانده می‌شود و هرگز به مرورگر کامل برنمی‌گردد */
  apifyApiToken: string;
}

/** تنظیمات همگام‌سازی همان‌طور که پنل می‌بیند؛ توکن فقط به‌صورت پوشانده‌شده برمی‌گردد */
export type ImportSettingsView = Omit<ImportSettings, "apifyApiToken"> & {
  /** آیا توکنی برای Apify ذخیره شده است */
  apifyApiTokenSet: boolean;
  /** بخشی از توکن ذخیره‌شده برای یادآوری، بدون افشای کامل */
  apifyApiTokenHint: string;
};

export interface VehicleQuery {
  publishedOnly?: boolean;
  search?: string;
  brand?: string;
  fuelType?: string;
  transmission?: string;
  status?: string;
  yearMin?: number;
  yearMax?: number;
  priceMin?: number; // درهم
  priceMax?: number; // درهم
  sort?: "newest" | "price_asc" | "price_desc" | "year_desc" | "mileage_asc";
  limit?: number;
  offset?: number;
  /** فقط خودروهای سال ≥ ۲۰۲۳ (و سال نامشخص=۰ Pozitive باید pass) */
  yearOnly?: boolean;
}

export interface PriceLine {
  id: string;
  name: string;
  description: string;
  type: FeeType;
  rawValue: number;
  currency: FeeCurrency;
  amountToman: number;
}
export interface PriceBreakdown {
  aed: number;
  rate: number;
  baseToman: number;
  lines: PriceLine[];
  feesToman: number;
  totalToman: number;
}

/* ---------- مدیریت و استعلام خودرو ---------- */
export type TrackStatus = "in_transit" | "in_warehouse" | "delivered";

export interface TrackedVehicle {
  id: string;
  /** شماره‌ی ردیف نمایشی؛ به‌صورت خودکار تعیین و توسط مدیر قابل تغییر است */
  rowNumber: number;
  carName: string;
  /** ۶ رقم آخر شماره شاسی */
  chassisSuffix: string;
  ownerName: string;
  ownerPhone: string;
  status: TrackStatus;
  createdAt: string;
  updatedAt: string;
}

export type TrackedVehicleInput = Omit<TrackedVehicle, "id" | "createdAt" | "updatedAt">;

export interface TrackedVehicleQuery {
  /** جستجو در نام ماشین و نام مالک */
  search?: string;
  /** ۶ رقم آخر شاسی */
  chassis?: string;
  status?: string;
  sort?: "row_asc" | "row_desc" | "newest" | "oldest";
  limit?: number;
  offset?: number;
}

/** اطلاعاتی که صفحه‌ی عمومی استعلام مجاز به دیدن آن است (بدون نام مالک و شماره تماس) */
export interface PublicTrackedVehicle {
  carName: string;
  chassisSuffix: string;
  status: TrackStatus;
}

/* ---------- آمار بازدید سایت ---------- */
export type AnalyticsDevice = "mobile" | "desktop" | "tablet";
export type AnalyticsSource = "organic" | "direct" | "social" | "referral" | "paid" | "other";

/** رویدادی که مرورگر می‌فرستد (بدون داده‌ی شخصی؛ شناسه‌ها تصادفی و بدون IP ذخیره می‌شوند) */
export interface AnalyticsEventInput {
  /** شناسه‌ی یکتای رویداد برای جلوگیری از ثبت تکراری */
  eventId: string;
  path: string;
  title: string;
  referrer: string;
  /** فقط برای تشخیص کمپین (gclid/utm) استفاده می‌شود و ذخیره نمی‌شود */
  search?: string;
  isBot: boolean;
}

/** رویداد ذخیره‌شده در دیتابیس (دستگاه/مرورگر/سیستم‌عامل سمت سرور از User-Agent استخراج می‌شوند) */
export interface AnalyticsEvent {
  id: string;
  occurredAt: string;
  /** روز به وقت تهران (YYYY-MM-DD) */
  day: string;
  path: string;
  title: string;
  source: AnalyticsSource;
  referrerHost: string;
  device: AnalyticsDevice;
  os: string;
  browser: string;
  sessionId: string;
  visitorId: string;
  isNewVisitor: boolean;
  isBot: boolean;
  isAdmin: boolean;
}

export interface AnalyticsCounts {
  visitors: number;
  pageViews: number;
  sessions: number;
  newUsers: number;
  returningUsers: number;
}

export interface AnalyticsDailyPoint extends AnalyticsCounts {
  /** YYYY-MM-DD */
  date: string;
}

export interface AnalyticsTopPage {
  path: string;
  title: string;
  pageViews: number;
  visitors: number;
}

export interface AnalyticsBucket {
  key: string;
  value: number;
}

/** خروجی خام ذخیره‌ساز برای یک بازه؛ درصدها در رابط کاربری محاسبه می‌شوند */
export interface AnalyticsAggregate {
  from: string;
  to: string;
  totals: AnalyticsCounts;
  previous: AnalyticsCounts;
  daily: AnalyticsDailyPoint[];
  topPages: AnalyticsTopPage[];
  sources: AnalyticsBucket[];
  devices: AnalyticsBucket[];
  browsers: AnalyticsBucket[];
  operatingSystems: AnalyticsBucket[];
  excluded: { bots: number; admins: number };
}

export interface AnalyticsRealtime {
  active5: number;
  active30: number;
  pageViews5: number;
  pageViews30: number;
  livePages: { path: string; viewers: number }[];
  updatedAt: string;
}

/* ---------- سئو ---------- */

/** تنظیمات سئوی قابل‌مدیریت برای یک مسیر؛ روی متادیتای واقعی همان صفحه اعمال می‌شود */
export interface SeoPageSetting {
  /** مسیر کامل مثل / یا /catalog یا /catalog/<id> */
  path: string;
  title: string;
  description: string;
  keywords: string;
  ogImage: string;
  canonical: string;
  noindex: boolean;
  updatedAt: string;
}

/** ورودی ویرایش سئوی صفحه */
export type SeoPageInput = Omit<SeoPageSetting, "updatedAt">;


/** شناسه‌های غیرمحرمانه‌ی سرویس‌های گوگل (کلیدهای خصوصی فقط در متغیرهای محیطی سرور هستند) */
export interface SeoIntegrations {
  gscSiteUrl: string;
  ga4PropertyId: string;
  ga4MeasurementId: string;
  pageSpeedUrl: string;
  updatedAt: string;
}

/* ---------- درخواست حمل از دبی ---------- */
export type TransportCondition = "zero" | "used";
export type TransportCity = "chabahar" | "milk" | "anzali" | "sarkhs";

export interface TransportCityOption {
  key: TransportCity;
  label: string;
  fee: number;
}

export const TRANSPORT_CITIES: TransportCityOption[] = [
  { key: "chabahar", label: "منطقه آزاد چابهار", fee: 3500 },
  { key: "milk", label: "منطقه آزاد میلک (زابل)", fee: 4500 },
  { key: "anzali", label: "منطقه آزاد انزلی", fee: 4500 },
  { key: "sarkhs", label: "منطقه آزاد سرخس", fee: 4000 },
];

export function transportCityLabel(key: string): string {
  return TRANSPORT_CITIES.find((c) => c.key === key)?.label ?? key;
}

export function transportCityFee(key: string): number {
  return TRANSPORT_CITIES.find((c) => c.key === key)?.fee ?? 0;
}

export interface TransportRequest {
  id: string;
  carModel: string;
  modelYear: number;
  condition: TransportCondition;
  city: TransportCity;
  feeAed: number;
  ownerName: string;
  ownerPhone: string;
  status: RequestStatus;
  submittedAt: string;
}

export type TransportRequestInput = Omit<TransportRequest, "id" | "status" | "submittedAt">;
