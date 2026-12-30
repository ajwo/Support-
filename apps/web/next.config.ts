import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@support/db", "@support/email"],
};

export default nextConfig;
