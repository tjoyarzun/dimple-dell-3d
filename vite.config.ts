import react from "@vitejs/plugin-react-swc";
import path from "path";
// `vitest/config` re-exports Vite's defineConfig with the `test` block typed.
import { defineConfig } from "vitest/config";

export default defineConfig({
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
