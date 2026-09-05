import react from "@vitejs/plugin-react-swc";
import path from "path";
// `vitest/config` re-exports Vite's defineConfig with the `test` block typed.
import { defineConfig } from "vitest/config";

export default defineConfig({
  /**
   * Relative asset URLs.
   *
   * The default emits `/assets/...`, which resolves against the ORIGIN and so
   * 404s the moment the app is served from anything but the root. This is
   * deployed to Vercel and embedded in an iframe on oyarzun.com, where the path
   * is not guaranteed to stay at `/`. "./" works at the root and at any
   * subpath, and needs no rebuild if the path changes later.
   *
   * Safe here because the app has no client-side router — there is one page, so
   * there is no deep URL for a relative path to resolve wrongly against.
   */
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    // Every test here is pure logic — schema validation, polygon areas, 2D
    // collision. Nothing renders, so no DOM environment is needed.
    environment: "node",
    include: ["src/**/*.test.ts", "tools/**/*.test.ts"],
  },
});
