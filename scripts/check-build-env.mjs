// Fails the build early, with a clear message, when the browser bundle would ship without Supabase settings.
// (VITE_* values are read at BUILD time; in Cloudflare set them under Build variables.)
if (process.env.SKIP_ENV_CHECK === "1") process.exit(0);
const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(name => !process.env[name]?.trim());
if (missing.length) {
  console.error(`\n[build] Missing build variable(s): ${missing.join(", ")}`);
  console.error("[build] Cloudflare: Workers & Pages > your project > Settings > Build > Variables and secrets.");
  console.error("[build] Local: put them in .env, or run with SKIP_ENV_CHECK=1 to skip this check.\n");
  process.exit(1);
}
