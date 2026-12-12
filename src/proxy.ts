import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/** پاسخ‌های پنل و لاگین هرگز نباید در مرورگر یا کش میانی ذخیره شوند؛ وگرنه کاربر وارد شده صفحه‌ی لاگین قدیمی می‌بیند. */
function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.headers.set("Pragma", "no-cache");
  res.headers.set("Expires", "0");
  return res;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/admin/login") {
    // اگر قبلاً وارد شده، مستقیم به داشبورد برود
    if (await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value)) {
      return noStore(NextResponse.redirect(new URL("/admin", request.url)));
    }
    return noStore(NextResponse.next());
  }
  if (!(await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value))) {
    const url = new URL("/admin/login", request.url);
    if (pathname !== "/admin") url.searchParams.set("redirect", pathname);
    return noStore(NextResponse.redirect(url));
  }
  return noStore(NextResponse.next());
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
