import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OfflineGate from "./OfflineGate";

describe("offline gate", () => {
  it("keeps the panel mounted behind the offline card instead of throwing its state away", () => {
    const html = renderToStaticMarkup(<OfflineGate><div id="panel-content">چت و مدل محلی</div></OfflineGate>);
    expect(html).toContain('id="panel-content"');
    expect(html).toContain("چت و مدل محلی");
  });

  it("shows the offline card as a fixed layer over the panel, retried by the online event", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    expect(css).toMatch(/\.offline-gate-overlay \{[^}]*position: fixed;[^}]*inset: 0;/u);
    const source = readFileSync(path.resolve(import.meta.dirname, "./OfflineGate.tsx"), "utf8");
    expect(source).toContain('window.addEventListener("online"');
    expect(source).toContain('window.addEventListener("pageshow"');
    expect(source).toContain("onAppResume(sync)");
    // The old gate replaced the whole app; it must not render children conditionally again.
    expect(source).not.toContain("if (online) return");
  });
});
