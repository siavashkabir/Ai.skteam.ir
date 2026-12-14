import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_PATHS } from "../client/src/pages/PublicSite";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

describe("technical SEO of the released files", () => {
  it("publishes a sitemap with every public page and a lastmod", () => {
    const sitemap = read("client/public/sitemap.xml");
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    expect(urls[0]).toBe("https://ai.skteam.ir/");
    for (const path of PUBLIC_PATHS) expect(urls).toContain(`https://ai.skteam.ir${path}`);
    expect((sitemap.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) ?? []).length).toBe(urls.length);
  });

  it("keeps the panel and the sign-in page out of the index in robots.txt and headers", () => {
    const robots = read("client/public/robots.txt");
    expect(robots).toContain("Sitemap: https://ai.skteam.ir/sitemap.xml");
    expect(robots).toContain("Disallow: /login");
    expect(robots).toContain("Disallow: /admin");
    const headers = read("client/public/_headers");
    expect(headers).toContain("X-Robots-Tag: noindex, nofollow");
  });

  it("has hreflang, canonical and the three JSON-LD blocks in the shell", () => {
    const html = read("client/index.html");
    expect(html).toContain('<link rel="alternate" hreflang="fa-IR"');
    expect(html).toContain('<link rel="canonical" href="https://ai.skteam.ir/"');
    expect(html).toContain('"@type": "SoftwareApplication"');
    expect(html).toContain('"@type": "Organization"');
    expect(html).toContain('"@type": "FAQPage"');
    expect(html).toContain('property="og:image:alt"');
  });

  it("has exactly the public pages plus the invite and terms pages", () => {
    expect([...PUBLIC_PATHS].sort()).toEqual(["/about", "/coding", "/faq", "/features", "/invite", "/media", "/pricing", "/terms"]);
  });
});
