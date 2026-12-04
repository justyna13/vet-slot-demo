const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-authenticated Route Handlers (plan section 12).
 * State-changing requests must come from the app's own origin. Requests
 * without `Origin` and `Sec-Fetch-Site` (non-browser clients) carry no
 * ambient browser cookies by accident, so they are allowed.
 */
export function isSameOriginRequest(
  request: Request,
  trustedOrigins: readonly string[],
) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const fetchSite = request.headers.get("sec-fetch-site");

  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const origin = request.headers.get("origin");

  if (origin) {
    return trustedOrigins.includes(origin);
  }

  return true;
}

export function getClientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}
