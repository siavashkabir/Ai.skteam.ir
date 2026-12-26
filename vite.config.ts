import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// Local development: run `pnpm dev:worker` (wrangler dev, port 8787) next to `pnpm dev`.
// Vite then proxies /api to the Worker, exactly like Cloudflare does in production.
// The Android bundle is loaded from https://localhost, so its asset URLs must be relative.
const isAndroidBuild = process.env.VITE_PLATFORM === "android";

export default defineConfig({
  base: isAndroidBuild ? "./" : "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "client", "src") },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Separate stable vendor chunks. Heavy section libraries stay with their lazy section so a
        // public visit never downloads chat, markdown highlighting, charts or the Supabase client.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/node_modules\/(react|react-dom|scheduler|wouter)\//.test(id)) return "vendor-react";
          if (/node_modules\/@supabase\//.test(id)) return "vendor-supabase";
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: false } },
    fs: { strict: true, deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.*"] },
  },
});
