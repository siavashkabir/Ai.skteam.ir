import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INDEXABLE_AUTH_PATHS, PUBLIC_PATHS } from "../client/src/pages/PublicSite";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

describe("technical SEO of the released files", () => {
  it("publishes a sitemap with the home page, every public page, login/signup and a lastmod", () => {
    const sitemap = read("client/public/sitemap.xml");
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    expect(urls[0]).toBe("https://ai.skteam.ir/");
    for (const path of PUBLIC_PATHS) expect(urls).toContain(`https://ai.skteam.ir${path}`);
    for (const path of INDEXABLE_AUTH_PATHS) expect(urls).toContain(`https://ai.skteam.ir${path}`);
    expect((sitemap.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) ?? []).length).toBe(urls.length);
  });

  it("lets search engines index the home, login and signup pages and keeps the panel out", () => {
    const robots = read("client/public/robots.txt");
    expect(robots).toContain("Sitemap: https://ai.skteam.ir/sitemap.xml");
    expect(robots).toContain("Allow: /login");
    expect(robots).toContain("Allow: /signup");
    expect(robots).not.toContain("Disallow: /login");
    expect(robots).not.toContain("Disallow: /signup");
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Disallow: /chat");
    const headers = read("client/public/_headers");
    expect(headers).toContain("X-Robots-Tag: noindex, nofollow");
    expect(headers).not.toContain("/login\n  X-Robots-Tag: noindex");
    expect(headers).not.toContain("/signup\n  X-Robots-Tag: noindex");
    expect(headers).toContain("/admin\n  X-Robots-Tag: noindex, nofollow");
  });

  it("has hreflang, canonical, Open Graph, Twitter card and the three JSON-LD blocks in the shell", () => {
    const html = read("client/index.html");
    expect(html).toContain('<link rel="alternate" hreflang="fa-IR"');
    expect(html).toContain('<link rel="canonical" href="https://ai.skteam.ir/"');
    expect(html).toContain('"@type": "SoftwareApplication"');
    expect(html).toContain('"@type": "Organization"');
    expect(html).toContain('"@type": "FAQPage"');
    expect(html).toContain('property="og:image:alt"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain("https://skteam.ir");
    expect(html).toContain("https://t.me/Siavashska");
  });

  it("lists the public home page plus the content pages and the indexable auth pages", () => {
    expect([...PUBLIC_PATHS].sort()).toEqual(["/", "/about", "/coding", "/download", "/faq", "/features", "/invite", "/media", "/pricing", "/terms"]);
    expect([...INDEXABLE_AUTH_PATHS]).toEqual(["/login", "/signup"]);
  });

  it("has visible home content for about, FAQ, terms and contact links", () => {
    const site = read("client/src/pages/PublicSite.tsx");
    expect(site).toContain('title: "درباره ما"');
    expect(site).toContain('title: "قوانین و مقررات"');
    expect(site).toContain('title: "تماس با ما"');
    expect(site).toContain("پرسش‌های پرتکرار");
    expect(site).toContain("https://skteam.ir");
    expect(site).toContain("https://t.me/Siavashska");
    expect(site).toContain("FAQPage");
    expect(read("client/src/lib/seo.ts")).toContain("application/ld+json");
  });
});
