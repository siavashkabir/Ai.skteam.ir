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
]) {
  if (!worker.includes(registration)) {
    console.error(`✗ Missing route registration: ${registration}`);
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
