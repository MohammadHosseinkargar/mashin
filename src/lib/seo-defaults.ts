/**
 * مقادیر پیش‌فرض سئوی صفحه‌های ثابت سایت؛ مشترک بین تولید متادیتا (سرور) و پنل مدیریت.
 * هر مقدار را می‌توان از پنل «مدیریت SEO صفحات» بازنویسی کرد.
 */

export interface PageSeoDefaults {
  title: string;
  description: string;
  keywords: string;
}

export interface ManagedPageDefinition {
  path: string;
  label: string;
  group: "اصلی" | "محتوا" | "حقوقی";
  defaults: PageSeoDefaults;
}

export const SITE_NAME = "گاراژ";
export const DEFAULT_OG_IMAGE = "/og-image.jpg";

export const MANAGED_PAGES: ManagedPageDefinition[] = [
  {
    path: "/",
    label: "صفحه‌ی اصلی",
    group: "اصلی",
    defaults: {
      title: "واردات خودرو از امارات و استعلام قیمت ماشین دبی",
      description:
        "گاراژ؛ خدمات وارداتی خودرو از امارات و استعلام قیمت ماشین دبی با محاسبه‌ی لحظه‌ای هزینه‌ها، حمل بیمه‌شده و ترخیص تا تحویل در ایران.",
      keywords:
        "استعلام قیمت ماشین دبی، استعلام ماشین گاراژ، خدمات وارداتی گاراژ، واردات خودرو از امارات، خرید خودرو از دبی، ترخیص خودرو",
    },
  },
  {
    path: "/catalog",
    label: "کاتالوگ خودروها",
    group: "اصلی",
    defaults: {
      title: "کاتالوگ خودروهای آماده‌ی واردات از امارات",
      description:
        "خودروهای موجود در امارات را با قیمت درهم و برآورد قیمت نهایی در ایران ببینید؛ فیلتر بر اساس برند، سال ساخت، کارکرد و بودجه.",
      keywords: "کاتالوگ خودرو، استعلام قیمت ماشین دبی، خرید خودرو از امارات، خودرو موجود امارات",
    },
  },
  {
    path: "/vehicle-status",
    label: "استعلام وضعیت خودرو",
    group: "اصلی",
    defaults: {
      title: "استعلام وضعیت خودروی در حال واردات",
      description: "با وارد کردن ۶ رقم آخر شماره شاسی، وضعیت خودروی در حال واردات خود را در مسیر، انبار یا تحویل‌شده ببینید.",
      keywords: "استعلام خودرو، پیگیری واردات خودرو، وضعیت شاسی خودرو",
    },
  },
  {
    path: "/about",
    label: "درباره ما",
    group: "محتوا",
    defaults: {
      title: "درباره‌ی گاراژ و روش شفاف واردات",
      description:
        "با فرایند واردات خودرو از امارات در گاراژ آشنا شوید: بازرسی و اصالت، هزینه‌ی شفاف، حمل مطمئن و همراهی تا ترخیص و تحویل خودرو.",
      keywords: "درباره گاراژ، واردات خودرو، روش کار واردات خودرو از امارات",
    },
  },
  {
    path: "/contact",
    label: "تماس با ما",
    group: "محتوا",
    defaults: {
      title: "تماس و درخواست مشاوره‌ی رایگان",
      description: "برای مشاوره‌ی رایگان واردات خودرو از امارات تماس بگیرید؛ راه‌های ارتباطی و فرم درخواست مشاوره‌ی گاراژ.",
      keywords: "تماس با گاراژ، مشاوره خرید خودرو، پشتیبانی واردات خودرو",
    },
  },
  {
    path: "/privacy",
    label: "سیاست حریم خصوصی",
    group: "حقوقی",
    defaults: {
      title: "سیاست حریم خصوصی و شیوه‌ی جمع‌آوری آمار",
      description: "توضیح می‌دهیم چه داده‌ای در سایت گاراژ جمع‌آوری می‌شود، آمار بازدید چگونه و بدون داده‌ی شخصی ثبت می‌شود و چگونه می‌توانید آن را محدود کنید.",
      keywords: "حریم خصوصی، کوکی، آمار بازدید",
    },
  },
];

export function managedPageDefaults(path: string): PageSeoDefaults | null {
  return MANAGED_PAGES.find((p) => p.path === path)?.defaults ?? null;
}

export function managedPageLabel(path: string): string {
  return MANAGED_PAGES.find((p) => p.path === path)?.label ?? path;
}
