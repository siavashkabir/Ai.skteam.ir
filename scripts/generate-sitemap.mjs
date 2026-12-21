#!/usr/bin/env node
/**
 * Writes sitemap.xml with the public pages and today's lastmod.
 * Runs before `vite build`, so the file in dist always matches the release date.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ORIGIN = "https://ai.skteam.ir";
const pages = [
  { path: "/login", priority: "0.7" },
  { path: "/signup", priority: "0.7" },
  { path: "/features", priority: "0.9" },
  { path: "/coding", priority: "0.9" },
  { path: "/media", priority: "0.9" },
  { path: "/pricing", priority: "0.8" },
  { path: "/terms", priority: "0.7" },
  { path: "/faq", priority: "0.8" },
  { path: "/about", priority: "0.6" },
  { path: "/invite", priority: "0.6" },
  { path: "/download", priority: "0.8" },
];

const today = new Date().toISOString().slice(0, 10);
const urls = [
  `  <url>\n    <loc>${ORIGIN}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>`,
  ...pages.map(page => `  <url>\n    <loc>${ORIGIN}${page.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${page.priority}</priority>\n  </url>`),
];

const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
const target = resolve(import.meta.dirname, "..", "client", "public", "sitemap.xml");
writeFileSync(target, xml, "utf8");
console.log(`sitemap.xml written with ${urls.length} URLs (lastmod ${today})`);
