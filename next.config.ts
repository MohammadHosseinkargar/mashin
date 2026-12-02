import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // نشانگر زردِ ابزار توسعه‌ی Next در گوشه‌ی صفحه (فقط حالت dev) نمایش داده نشود
  devIndicators: false,
  serverExternalPackages: ["pg", "exceljs"],
  turbopack: { root: process.cwd() },
  experimental: { agentUpgrade: "security" },
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
