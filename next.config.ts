import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { staticSecurityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  // Playwright runs its own dev server next to `pnpm dev`; `next dev` locks
  // its build folder, so the e2e server builds into `.next/e2e`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: staticSecurityHeaders }];
  },
};
const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
