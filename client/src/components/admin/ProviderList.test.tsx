import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProviderTable, type ProviderRow } from "./ProviderList";

const rows: ProviderRow[] = [
  {
    id: "p1", providerName: "Apinex", displayName: "Apinex openai-compatible free/deepseek-v4.1-flash",
    endpoint: "https://apinex.test/v1", apiType: "openai-compatible", defaultModel: "deepseek-v4.1-flash",
    enabled: true, healthStatus: "healthy", lastError: null, lastTestedAt: "2026-12-17T10:00:00.000Z",
    keyConfigured: true, memberVisible: true,
  },
  {
    id: "p2", providerName: "Cloudflare", displayName: "Cloudflare",
    endpoint: "https://api.cloudflare.com/client/v4/accounts/x/ai/v1", apiType: "openai-compatible", defaultModel: null,
    enabled: true, healthStatus: "error", lastError: "HTTP_401 rejected key", lastTestedAt: null,
    keyConfigured: false, memberVisible: false,
  },
  {
    id: "p3", providerName: "Everypixel", displayName: "Everypixel",
    endpoint: "https://api.everypixel.com/v1", apiType: "openai-compatible", defaultModel: null,
    enabled: false, healthStatus: "healthy", lastError: null, lastTestedAt: null,
    keyConfigured: true, memberVisible: true,
    ineffective: true, ineffectiveReason: "فقط تحلیل تصویر انجام می‌دهد و خروجی نمی‌سازد.",
  },
];

function renderTable() {
  return renderToStaticMarkup(
    <ProviderTable
      providers={rows}
      language="fa"
      busy={{}}
      sortKey="providerName"
      sortAsc
      onSort={() => undefined}
      onAction={() => undefined}
      onToggleMember={() => undefined}
    />,
  );
}

describe("provider list table layout", () => {
  it("wraps the table in its own horizontal scroll area with readable column classes", () => {
    const html = renderTable();
    expect(html).toContain('class="admin-table-wrap"');
    expect(html).toContain('class="admin-table provider-table"');
    expect(html).toContain('class="provider-name-cell"');
    expect(html).toContain('class="provider-name" dir="auto">Apinex openai-compatible free/deepseek-v4.1-flash</div>');
    expect(html).toContain('class="provider-name" dir="auto">Cloudflare</div>');
    expect(html).toContain('class="provider-actions"');
  });

  it("gives the name column a real minimum width and never breaks names letter by letter", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    expect(css).toMatch(/\.admin-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
    expect(css).toMatch(/\.admin-panel table,\s*\.admin-table\s*\{[^}]*min-width:\s*660px/);
    expect(css).toMatch(/\.provider-name-cell\s*\{[^}]*min-width:\s*230px/);
    expect(css).toMatch(/\.provider-name\s*\{[^}]*overflow-wrap:\s*break-word/);
    expect(css).toMatch(/\.provider-name\s*\{[^}]*word-break:\s*normal/);
    expect(css).toMatch(/@media \(max-width: 780px\)\s*\{[\s\S]*?\.admin-panel table,\s*\.admin-table\s*\{\s*min-width:\s*720px/);
    // The old crushed layout must be gone: the name cell carries no inline nowrap style.
    expect(renderTable()).not.toMatch(/class="provider-name"[^>]*style="[^"]*nowrap/);
  });

  it("marks an ineffective media provider with its reason instead of a green healthy badge", () => {
    const html = renderTable();
    expect(html).toContain("ناکارآمد");
    expect(html).toContain("فقط تحلیل تصویر انجام می‌دهد و خروجی نمی‌سازد.");
  });
});
