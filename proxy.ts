import { getSessionCookie } from "better-auth/cookies";
import { hasLocale } from "next-intl";
import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";

import { routing } from "./i18n/routing";
import { buildContentSecurityPolicy } from "./lib/security-headers";

const handleI18nRouting = createMiddleware(routing);

const PROTECTED_PREFIXES = ["/account", "/book", "/staff", "/admin"];

function stripLocale(pathname: string) {
  const [, first, ...rest] = pathname.split("/");
  return hasLocale(routing.locales, first) ? `/${rest.join("/")}` : pathname;
}

function isProtected(pathname: string) {
  const path = stripLocale(pathname);
  return PROTECTED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/**
 * Optimistic checks only: a missing session cookie redirects to the login
 * page early. Real authorization happens in every page, Route Handler and
 * Server Action (plan rule 5).
 */
export default function proxy(request: NextRequest) {
  if (isProtected(request.nextUrl.pathname) && !getSessionCookie(request)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const contentSecurityPolicy = buildContentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", contentSecurityPolicy);

  const rewrittenLocale = request.headers.get("x-next-intl-locale");
  const response = hasLocale(routing.locales, rewrittenLocale)
    ? NextResponse.next({ request: { headers: requestHeaders } })
    : handleI18nRouting(new NextRequest(request, { headers: requestHeaders }));

  response.headers.set("Content-Security-Policy", contentSecurityPolicy);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
