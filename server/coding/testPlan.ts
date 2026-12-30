/**
 * Finds the real test command of a repository from its files. A fresh repo without a package.json
 * or tests must not be reported as TESTS_RED: the right answer is "no tests found" with a clear
 * Persian message.
 */
export const NO_TESTS_FA =
  "در این مخزن تستی پیدا نشد. اول یک تست بنویس یا اسکریپت test را در package.json بگذار؛ هیچ فایلی تغییر نکرد.";

export const NO_TESTS_AFTER_WRITE_FA =
  "تستی در این مخزن شناسایی نشد. تغییرها روی شاخهٔ کاری ذخیره شدند ولی Pull Request ساخته نشد؛ اول یک تست یا اسکریپت test اضافه کن.";

export const TEST_TIMEOUT_FA =
  "اجرای تست در گیت‌هاب تمام نشد. کمی بعد دوباره تلاش کن؛ نتیجهٔ اجرا در GitHub Actions هست.";

export type TestRunner = "npm" | "vitest" | "jest" | "mocha" | "node" | "pytest" | "go" | "cargo" | "none";

export type TestPlan = {
  command: string | null;
  runner: TestRunner;
  reasonFa: string | null;
};

const TEST_FILE = /(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_.*\.py$|_test\.(py|go)$|(^|\/)tests?\/.*\.rs$/i;
const JS_TEST_FILE = /\.(test|spec)\.[cm]?jsx?$/i;
const TS_TEST_FILE = /\.(test|spec)\.[cm]?tsx?$/i;
const PY_TEST_FILE = /(^|\/)test_.*\.py$|_test\.py$|(^|\/)tests?\/.*\.py$/i;

/** `npm init` writes a placeholder test script that always exits 1; it is not a real test. */
export function isPlaceholderTestScript(script: string): boolean {
  const value = script.trim().toLowerCase();
  if (!value) return true;
  return /no test specified|exit\s+1\b|throw new error\(['"]no test/.test(value);
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const SCRIPT_ORDER = ["test", "test:unit", "test:run", "test:ci", "test:all", "tests", "unit"];

/**
 * Reads the tree (and package.json when present) to choose one real test command.
 * `readFile` is called only for package.json.
 */
export async function detectTestPlan(
  input: {
    paths: string[];
    readFile: (path: string) => Promise<{ ok: boolean; text: string }>;
  },
): Promise<TestPlan> {
  const paths = input.paths.map(path => path.replace(/^\.\//, ""));
  const has = (exact: string) => paths.some(path => path.toLowerCase() === exact.toLowerCase());
  const testFiles = paths.filter(path => TEST_FILE.test(path));

  if (has("package.json")) {
    const read = await input.readFile("package.json");
    const pkg = read.ok ? parseJson(read.text) : null;
    if (pkg) {
      const scripts = pkg.scripts && typeof pkg.scripts === "object" ? (pkg.scripts as Record<string, unknown>) : {};
      for (const key of SCRIPT_ORDER) {
        const value = scripts[key];
        if (typeof value !== "string" || isPlaceholderTestScript(value)) continue;
        const command = key === "test" ? "npm test" : `npm run ${key}`;
        return { command, runner: "npm", reasonFa: null };
      }
      if (testFiles.length > 0) {
        const deps = {
          ...(pkg.dependencies && typeof pkg.dependencies === "object" ? (pkg.dependencies as Record<string, unknown>) : {}),
          ...(pkg.devDependencies && typeof pkg.devDependencies === "object" ? (pkg.devDependencies as Record<string, unknown>) : {}),
        };
        const hasDep = (name: string) => Object.prototype.hasOwnProperty.call(deps, name);
        if (hasDep("vitest")) return { command: "npx vitest run", runner: "vitest", reasonFa: null };
        if (hasDep("jest") || hasDep("ts-jest")) return { command: "npx jest --ci", runner: "jest", reasonFa: null };
        if (hasDep("mocha")) return { command: "npx mocha", runner: "mocha", reasonFa: null };
        if (testFiles.some(path => JS_TEST_FILE.test(path))) return { command: "node --test", runner: "node", reasonFa: null };
        if (testFiles.some(path => TS_TEST_FILE.test(path))) return { command: "npx --yes vitest run", runner: "vitest", reasonFa: null };
      }
    }
    // A package.json without a test script or test files is still "no tests", not a red run.
    if (testFiles.length === 0) return { command: null, runner: "none", reasonFa: NO_TESTS_FA };
    // A test file exists but no runner is installed yet: let npx get vitest for TS tests.
    if (testFiles.some(path => TS_TEST_FILE.test(path))) return { command: "npx --yes vitest run", runner: "vitest", reasonFa: null };
    return { command: "node --test", runner: "node", reasonFa: null };
  }

  const hasPytestConfig = has("pytest.ini") || has("conftest.py") || (has("pyproject.toml") && (await input.readFile("pyproject.toml")).text.includes("pytest"));
  const pyTests = paths.filter(path => PY_TEST_FILE.test(path));
  if (pyTests.length > 0 || (hasPytestConfig && (has("requirements.txt") || has("pyproject.toml")))) {
    return { command: "python3 -m pip install -q pytest && python3 -m pytest -q", runner: "pytest", reasonFa: null };
  }
  if (has("go.mod") && paths.some(path => path.endsWith("_test.go"))) {
    return { command: "go test ./...", runner: "go", reasonFa: null };
  }
  if (has("cargo.toml") && (paths.some(path => /(^|\/)tests?\/.*\.rs$/i.test(path)) || paths.some(path => path.endsWith(".rs")))) {
    return { command: "cargo test", runner: "cargo", reasonFa: null };
  }
  return { command: null, runner: "none", reasonFa: NO_TESTS_FA };
}

/** True when a proposed edit can add or change tests or the test command itself. */
export function isTestRelatedPath(path: string): boolean {
  const value = path.replace(/^\.\//, "");
  if (/^(package\.json|pytest\.ini|pyproject\.toml|requirements\.txt|go\.mod|cargo\.toml|vitest\.config\.[cm]?[jt]s|jest\.config\.[cm]?[jt]s)$/i.test(value)) return true;
  return TEST_FILE.test(value);
}
