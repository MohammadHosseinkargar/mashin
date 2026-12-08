import type { SiteSettings, Vehicle } from "@/lib/types";
import { vehicleTitle } from "@/lib/db/store";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/seo";
import { STATUS_LABEL } from "@/lib/format";

/** تگ اسکریپت JSON-LD؛ داده‌ها فقط از محتوای واقعی صفحه ساخته می‌شوند. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

const LOGO = absoluteUrl("/icon-192.png");

/** کسب‌وکار واقعی: نمایشگاه/واردکننده‌ی خودرو (AutoDealer) همراه با اطلاعات تماس ثبت‌شده */
export function organizationSchema(settings: SiteSettings) {
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": ["AutoDealer", "Organization"],
    "@id": `${SITE_URL}/#organization`,
    name: settings.siteTitle || SITE_NAME,
    url: SITE_URL,
    description: settings.siteDescription,
    image: LOGO,
    logo: LOGO,
    areaServed: { "@type": "Country", name: "Iran" },
    knowsLanguage: "fa-IR",
  };
  if (settings.address) schema.address = { "@type": "PostalAddress", addressCountry: "IR", streetAddress: settings.address };
  if (settings.contactPhone) schema.telephone = settings.contactPhone;
  if (settings.contactEmail) schema.email = settings.contactEmail;
  return schema;
}

/** سایت و جست‌وجوی داخلی کاتالوگ */
export function websiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    url: SITE_URL,
    name: SITE_NAME,
    inLanguage: "fa-IR",
    publisher: { "@id": `${SITE_URL}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/catalog?search={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };
}

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbSchema(items: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function faqSchema(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/**
 * خودرو به‌عنوان Product با پیشنهاد قیمت واقعی برآوردی.
 * قیمت به تومان محاسبه می‌شود و در اسکیما به ریال (IRR) ارائه می‌شود.
 */
export function vehicleSchema(vehicle: Vehicle, priceToman: number) {
  const images = vehicle.images.map(absoluteUrl).slice(0, 6);
  const schema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: vehicleTitle(vehicle),
    description: vehicle.description || `${vehicleTitle(vehicle)} آماده‌ی واردات از امارات.`,
    brand: { "@type": "Brand", name: vehicle.brand },
    sku: vehicle.id,
    category: "خودرو",
    itemCondition: "https://schema.org/UsedCondition",
    additionalProperty: [
      { "@type": "PropertyValue", name: "سال ساخت", value: vehicle.modelYear },
      { "@type": "PropertyValue", name: "کارکرد", value: `${vehicle.mileage} کیلومتر` },
      { "@type": "PropertyValue", name: "وضعیت", value: STATUS_LABEL[vehicle.status] ?? vehicle.status },
    ],
  };
  if (images.length) schema.image = images;
  if (priceToman > 0) {
    schema.offers = {
      "@type": "Offer",
      url: absoluteUrl(`/catalog/${vehicle.id}`),
      priceCurrency: "IRR",
      price: Math.round(priceToman * 10),
      availability: vehicle.status === "unavailable" ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      seller: { "@id": `${SITE_URL}/#organization` },
    };
  }
  return schema;
}
