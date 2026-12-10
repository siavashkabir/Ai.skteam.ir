// Checks the machine and the repo before an Android build. Missing SDK or JDK
// is a warning, because the web deploy does not need them.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const problems = [];
const warnings = [];

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

if (!existsSync("capacitor.config.ts")) problems.push("capacitor.config.ts is missing");
if (!existsSync("android")) problems.push("android/ is missing (run npx cap add android)");
if (!existsSync("dist/public/index.html")) warnings.push("dist/public is missing (run pnpm mobile:sync)");

const java = run("java", ["-version"]);
if (!java && !run("java", ["--version"])) warnings.push("JDK 17 was not found on PATH");
else {
  const version = `${java ?? ""}${run("java", ["--version"]) ?? ""}`;
  if (!/version "1[7-9]|version "2[0-9]/.test(version)) warnings.push("JDK 17 or newer is recommended");
}

if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
  warnings.push("ANDROID_HOME is not set (Android Studio is needed for the APK)");
} else {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!existsSync(`${sdk}/platforms/android-34`)) warnings.push("Android SDK platform 34 is not installed");
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (!pkg.scripts?.["mobile:sync"]) problems.push("package.json has no mobile:sync script");

console.log("SK Team mobile check");
for (const warning of warnings) console.log(`  warn: ${warning}`);
for (const problem of problems) console.log(`  fail: ${problem}`);
if (!warnings.length && !problems.length) console.log("  ok");
process.exit(problems.length ? 1 : 0);
