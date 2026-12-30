import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@support/db", "@support/email"],
};

export default nextConfig;
