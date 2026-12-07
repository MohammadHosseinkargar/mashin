import type { Metadata, Viewport } from "next";
import "@fontsource-variable/vazirmatn";
import "./globals.css";
import { Toaster } from "sonner";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: { default: "گاراژ | واردات خودرو از امارات، از چابهار تا سراسر ایران", template: "%s | گاراژ" },
  description: "خرید و واردات خودرو از امارات با قیمت نهایی شفاف، محاسبه‌ی لحظه‌ای هزینه‌ها و پشتیبانی کامل تا ترخیص؛ از مجموعه‌ی گاراژ.",
  applicationName: "گاراژ",
  category: "automotive",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "گاراژ" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
  openGraph: {
    type: "website",
    locale: "fa_IR",
    siteName: "گاراژ",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "واردات خودرو از امارات با گاراژ" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "گاراژ | واردات خودرو از امارات",
    description: "خرید و واردات خودرو از امارات با قیمت نهایی شفاف و پشتیبانی تا ترخیص.",
    images: ["/og-image.jpg"],
  },
  // گوگل فقط فاو‌آیکن‌های مربعی با اندازه‌ی مضرب ۴۸ پیکسل را در نتایج جست‌وجو نشان می‌دهد
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.ico"],
  },
};

export const viewport: Viewport = {
  themeColor: "#070a12",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        {children}
        <Toaster
          position="top-center"
          dir="rtl"
          theme="dark"
          toastOptions={{ style: { fontFamily: "inherit", background: "#131a29", border: "1px solid rgb(255 255 255 / .1)", color: "#eef2fa" } }}
        />
      </body>
    </html>
  );
}
