import { NextRequest, NextResponse } from "next/server";

// Locale prefixes are the only routes that render, so the bare path has to go
// somewhere. Written by hand rather than pulled from next-intl: the whole
// framework surface this app needs is this redirect, and a routing library for
// one rule is a dependency to keep current for no return.
const LOCALES = ["en", "zh"] as const;
const DEFAULT_LOCALE = "en";

function preferredLocale(header: string | null): string {
  if (!header) return DEFAULT_LOCALE;
  // Accept-Language, best quality first. `zh-CN`, `zh-Hans` and `zh` all mean
  // the Chinese copy, so match on the primary subtag.
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.split("=")[1]) : 1 };
    })
    .filter((entry) => entry.tag && !Number.isNaN(entry.q))
    .sort((a, b) => b.q - a.q);

  for (const { tag } of ranked) {
    const primary = tag.split("-")[0];
    const match = LOCALES.find((locale) => locale === primary);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (LOCALES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  const locale = preferredLocale(request.headers.get("accept-language"));
  url.pathname = pathname === "/" ? `/${locale}` : `/${locale}${pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next's own assets and the files served from public/,
  // which includes the 32 MB ffmpeg core — redirecting that would break the
  // converter and is the kind of thing a matcher gets wrong quietly.
  matcher: ["/((?!_next|ffmpeg|.*\\..*).*)"],
};
