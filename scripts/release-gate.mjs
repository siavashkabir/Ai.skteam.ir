import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const required = [
  "server/worker.ts",
  "server/runRoutes.ts",
  "server/agent/agentRoutes.ts",
  "server/billing/billingRoutes.ts",
  "server/payments/paymentRoutes.ts",
  "server/media/mediaWorkerRoutes.ts",
  "server/teams/teamRoutes.ts",
  "server/monitoring/monitoringRoutes.ts",
  "server/push/pushRoutes.ts",
  "capacitor.config.ts",
  "client/src/lib/platform.ts",
  "supabase/migrations/20261210_0160_push_devices.sql",
  "client/src/components/studio/UnifiedStudio.tsx",
  "supabase/migrations/20261210_0100_teams_monitoring_release.sql",
];

let failed = false;

for (const path of required) {
  if (!existsSync(path)) {
    console.error(`✗ Missing: ${path}`);
    failed = true;
  } else {
    console.log(`✓ ${path}`);
  }
}

const forbidden = [
  /SUPABASE_SERVICE_ROLE_KEY\s*=\s*["'][^"']+["']/,
  /SK_RUNNER_SECRET\s*=\s*["'][^"']+["']/,
  /SK_MEDIA_RUNNER_SECRET\s*=\s*["'][^"']+["']/,
  /SK_ZARINPAL_MERCHANT_ID\s*=\s*["'][^"']+["']/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
];

const scanFiles = required.filter((path) => existsSync(path) && /\.(ts|tsx|js|mjs|sql)$/.test(path));

for (const path of scanFiles) {
  const source = readFileSync(path, "utf8");
  for (const pattern of forbidden) {
    if (pattern.test(source)) {
      console.error(`✗ Potential secret: ${path}`);
      failed = true;
    }
  }
}

const worker = existsSync("server/worker.ts") ? readFileSync("server/worker.ts", "utf8") : "";

for (const registration of [
  "registerRunRoutes(app)",
  "registerAgentRoutes(app)",
  "registerBillingRoutes(app)",
  "registerPaymentRoutes(app)",
  "registerMediaWorkerRoutes(app)",
  "registerTeamRoutes(app)",
  "registerMonitoringRoutes(app)",
  "registerPushRoutes(app)",
]) {
  if (!worker.includes(registration)) {
    console.error(`✗ Missing route registration: ${registration}`);
    failed = true;
  }
}

// Android app: no signing material or Firebase file in git, no service role key in the app.
if (!existsSync("android")) {
  console.error("✗ Missing: android/ (run npx cap add android)");
  failed = true;
}

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
for (const path of tracked) {
  if (/\.(jks|keystore)$/.test(path) || /(^|\/)keystore\.properties$/.test(path) || /(^|\/)google-services\.json$/.test(path) || /(^|\/)local\.properties$/.test(path)) {
    console.error(`✗ Secret file tracked in git: ${path}`);
    failed = true;
  }
}

for (const path of tracked.filter((item) => /^(client|android)\//.test(item) && /\.(ts|tsx|js|jsx|kt|java|xml|json|gradle)$/.test(item))) {
  const source = readFileSync(path, "utf8");
  // An error code name is fine; an assigned service-role key is not.
  if (/SUPABASE_SERVICE_ROLE_KEY\s*[=:]\s*["'][^"']+/i.test(source) || /SERVICE_ROLE_KEY\s*[=:]\s*["'][^"']+/i.test(source)) {
    console.error(`✗ Service role reference in app code: ${path}`);
    failed = true;
  }
}

if (failed) process.exit(1);

for (const [command, args] of [
  ["npx", ["tsc", "--noEmit", "-p", "tsconfig.json"]],
  ["npx", ["tsc", "--noEmit", "-p", "server/tsconfig.json"]],
  ["npx", ["vitest", "run"]],
  ["npx", ["vite", "build"]],
]) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  execFileSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
}

console.log("\n✓ Release gate passed");
