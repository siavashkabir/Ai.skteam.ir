import { describe, expect, it } from "vitest";
import { detectTestPlan, isPlaceholderTestScript, isTestRelatedPath, NO_TESTS_FA } from "./testPlan";

const noFiles = async () => ({ ok: false, text: "" });
const packageJson = (pkg: unknown) => async (path: string) => (path === "package.json" ? { ok: true, text: JSON.stringify(pkg) } : { ok: false, text: "" });

describe("test plan detection", () => {
  it("does not call a fresh empty repo a red test run", async () => {
    const plan = await detectTestPlan({ paths: [], readFile: noFiles });
    expect(plan.command).toBeNull();
    expect(plan.runner).toBe("none");
    expect(plan.reasonFa).toBe(NO_TESTS_FA);
    expect(plan.reasonFa).toContain("تستی پیدا نشد");
  });

  it("treats npm init's placeholder test script as no test", async () => {
    const plan = await detectTestPlan({
      paths: ["package.json", "index.js"],
      readFile: packageJson({ scripts: { test: "echo \"Error: no test specified\" && exit 1" } }),
    });
    expect(plan.command).toBeNull();
    expect(plan.reasonFa).toBe(NO_TESTS_FA);
    expect(isPlaceholderTestScript("echo \"Error: no test specified\" && exit 1")).toBe(true);
    expect(isPlaceholderTestScript("exit 1")).toBe(true);
    expect(isPlaceholderTestScript("vitest run")).toBe(false);
  });

  it("runs package.json's real test script", async () => {
    const plan = await detectTestPlan({
      paths: ["package.json", "src/a.ts"],
      readFile: packageJson({ scripts: { test: "vitest run" } }),
    });
    expect(plan.command).toBe("npm test");
    expect(plan.runner).toBe("npm");
    expect(plan.reasonFa).toBeNull();
  });

  it("picks a real test:* script when plain test is missing", async () => {
    const plan = await detectTestPlan({
      paths: ["package.json", "tests/a.test.ts"],
      readFile: packageJson({ scripts: { "test:unit": "jest --ci" } }),
    });
    expect(plan.command).toBe("npm run test:unit");
  });

  it("uses the installed runner when there is no test script", async () => {
    const vitest = await detectTestPlan({
      paths: ["package.json", "src/a.test.ts"],
      readFile: packageJson({ devDependencies: { vitest: "^2.0.0" } }),
    });
    expect(vitest.command).toBe("npx vitest run");
    expect(vitest.runner).toBe("vitest");

    const jest = await detectTestPlan({
      paths: ["package.json", "src/a.test.ts"],
      readFile: packageJson({ devDependencies: { jest: "^29.0.0" } }),
    });
    expect(jest.command).toBe("npx jest --ci");

    const node = await detectTestPlan({
      paths: ["package.json", "src/a.test.js"],
      readFile: packageJson({}),
    });
    expect(node.command).toBe("node --test");
  });

  it("finds python, go and cargo tests", async () => {
    const py = await detectTestPlan({ paths: ["tests/test_app.py", "app.py"], readFile: noFiles });
    expect(py.runner).toBe("pytest");
    expect(py.command).toContain("pytest");

    const go = await detectTestPlan({ paths: ["go.mod", "main_test.go"], readFile: noFiles });
    expect(go.command).toBe("go test ./...");

    const cargo = await detectTestPlan({ paths: ["Cargo.toml", "tests/flow.rs"], readFile: noFiles });
    expect(cargo.command).toBe("cargo test");
  });

  it("recognises paths that can add or change tests", () => {
    expect(isTestRelatedPath("package.json")).toBe(true);
    expect(isTestRelatedPath("src/a.test.ts")).toBe(true);
    expect(isTestRelatedPath("tests/test_api.py")).toBe(true);
    expect(isTestRelatedPath("src/a.ts")).toBe(false);
  });
});
