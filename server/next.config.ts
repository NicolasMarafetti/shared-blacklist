import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/SharedBlacklist.exe",
        headers: [
          { key: "Content-Type", value: "application/vnd.microsoft.portable-executable" },
          { key: "Content-Disposition", value: 'attachment; filename="SharedBlacklist.exe"' },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
