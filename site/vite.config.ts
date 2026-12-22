import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Served from https://<user>.github.io/wealth-ai-architecture/ on GitHub Pages.
export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "@data": path.resolve(import.meta.dirname, "../data"), "@docs": path.resolve(import.meta.dirname, "../docs") } },
  server: { fs: { allow: [".."] } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
