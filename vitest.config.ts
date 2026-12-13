import { defineConfig } from "vitest/config";
import path from "node:path";

const root = path.resolve(import.meta.dirname);

export default defineConfig({
  root,
  resolve: { alias: { "@": path.resolve(root, "client", "src") } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["server/**/*.test.ts", "client/src/**/*.test.ts", "client/src/**/*.test.tsx"],
  },
});
