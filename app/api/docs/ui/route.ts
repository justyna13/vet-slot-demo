const SWAGGER_UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0";
const CSS_INTEGRITY =
  "sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc";
const JS_INTEGRITY =
  "sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+";

/**
 * Swagger UI for the OpenAPI document at `/api/docs`. The proxy skips `/api`,
 * so this response sets its own CSP: the pinned CDN files (with SRI) and one
 * inline script allowed by a nonce.
 */
export function GET() {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vet Slot API</title>
<link rel="stylesheet" href="${SWAGGER_UI}/swagger-ui.css" integrity="${CSS_INTEGRITY}" crossorigin="anonymous">
</head>
<body>
<div id="swagger-ui"></div>
<script src="${SWAGGER_UI}/swagger-ui-bundle.js" integrity="${JS_INTEGRITY}" crossorigin="anonymous"></script>
<script nonce="${nonce}">
window.ui = SwaggerUIBundle({
  url: "/api/docs",
  dom_id: "#swagger-ui",
  deepLinking: true,
  validatorUrl: null,
});
</script>
</body>
</html>`;

  const contentSecurityPolicy = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${SWAGGER_UI}/`,
    `style-src 'unsafe-inline' ${SWAGGER_UI}/`,
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": contentSecurityPolicy,
    },
  });
}
