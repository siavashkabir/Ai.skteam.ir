const base = (process.env.SK_SMOKE_BASE_URL ?? "http://localhost:8787").replace(/\/+$/, "");

const checks = [
  ["/api/health/live", [200]],
  ["/api/health/ready", [200, 503]],
  ["/api/health", [200]],
];

let failed = false;

for (const [path, accepted] of checks) {
  try {
    const response = await fetch(`${base}${path}`);
    const ok = accepted.includes(response.status);
    console.log(`${ok ? "✓" : "✗"} ${path} -> ${response.status}`);
    if (!ok) failed = true;
  } catch (error) {
    failed = true;
    console.error(`✗ ${path}:`, error instanceof Error ? error.message : error);
  }
}

if (failed) process.exit(1);
