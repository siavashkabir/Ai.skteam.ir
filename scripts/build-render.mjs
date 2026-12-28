// Bundles the Node entry for Render into dist/render/server.mjs.
// Dependencies stay external and are installed from package.json on Render.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
mkdirSync(path.join(root, "dist", "render"), { recursive: true });

await build({
  entryPoints: [path.join(root, "server", "render-entry.ts")],
  outfile: path.join(root, "dist", "render", "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external",
  legalComments: "none",
  logLevel: "info",
});
