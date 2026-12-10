// Build the web bundle for the Android app: relative asset paths plus the API origin.
import { execSync } from "node:child_process";

process.env.VITE_PLATFORM = "android";
process.env.SKIP_ENV_CHECK = "1";

execSync("corepack pnpm exec vite build", { stdio: "inherit", env: process.env });
