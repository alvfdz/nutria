import type { NextConfig } from "next";

import { BACKUP_MAX_BYTES } from "./src/lib/backup/types";
import { SECURITY_HEADERS } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // Emits a self-contained server in `.next/standalone` for the Docker image.
  output: "standalone",
  // No `X-Powered-By: Next.js`: it only tells a scanner what to probe for.
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Next.js stops at 1 MB, less than a Backup can be. The extra 100 KB is
      // for what the form wraps around the file; the restore action enforces
      // the exact cap.
      bodySizeLimit: BACKUP_MAX_BYTES + 100 * 1024,
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },
};

export default nextConfig;
