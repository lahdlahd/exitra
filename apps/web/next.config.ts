import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@exitra/engine"],
  poweredByHeader: false,
  serverExternalPackages: ["@pm-amm/sdk", "@anchor-lang/core"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};
export default config;
