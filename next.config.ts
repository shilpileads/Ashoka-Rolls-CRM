import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // the new version is built in a second folder while the running one keeps serving; deploy.ps1 then switches over in seconds
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@electric-sql/pglite", "exceljs", "pdfkit", "google-auth-library", "pdf-parse", "mailparser", "mammoth"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
