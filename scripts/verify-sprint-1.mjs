import { existsSync, readFileSync } from "node:fs";

const required = [
  "client/src/components/studio/UnifiedStudio.tsx",
  "client/src/components/admin/ProviderWizard.tsx",
  "client/src/components/studio/timeline/RunTimeline.tsx",
  "client/src/components/studio/agent/PatchList.tsx",
  "client/src/components/billing/PaymentShell.tsx",
  "server/runRoutes.ts",
  "server/agent/agentRoutes.ts",
  "server/billing/billingRoutes.ts",
  "server/audit/audit.ts",
  "supabase/migrations/20261210_0020_agent_runs_tool_calls.sql",
  "supabase/migrations/20261210_0030_agent_integrations_and_patches.sql",
  "supabase/migrations/20261210_0040_credit_reservations_payments_audit.sql",
];

let failed = false;

for (const path of required) {
  if (!existsSync(path)) {
    failed = true;
    console.error(`✗ Missing: ${path}`);
  } else {
    console.log(`✓ ${path}`);
  }
}

const secretPatterns = [
  /service_role\s*[:=]\s*["'][^"']+["']/i,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
];

const scanFiles = required.filter((path) => existsSync(path) && /\.(ts|tsx|js|mjs|sql)$/.test(path));

for (const path of scanFiles) {
  const source = readFileSync(path, "utf8");
  for (const pattern of secretPatterns) {
    if (pattern.test(source)) {
      failed = true;
      console.error(`✗ Potential secret in: ${path}`);
    }
  }
}

if (failed) process.exit(1);
console.log("✓ Sprint 1 static verification passed");
