/** Small SEO helper: one place that sets the title, description, canonical and JSON-LD of a page. */

export type SeoInput = {
  title: string;
  description: string;
  path: string;
  locale?: "fa-IR" | "en";
  robots?: string;
  jsonLd?: unknown[];
};

const ORIGIN = "https://ai.skteam.ir";

function setMeta(attribute: "name" | "property", key: string, content: string): void {
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

function setLink(rel: string, href: string, extra?: Record<string, string>): void {
  const selector = extra?.hreflang ? `link[rel="${rel}"][hreflang="${extra.hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let tag = document.head.querySelector(selector);
  if (!tag) {
    tag = document.createElement("link");
    tag.setAttribute("rel", rel);
    if (extra?.hreflang) tag.setAttribute("hreflang", extra.hreflang);
    document.head.appendChild(tag);
  }
  tag.setAttribute("href", href);
}

/** Applies the SEO data of the current page. Safe to call on every render. */
export function applySeo(input: SeoInput): void {
  const url = `${ORIGIN}${input.path}`;
  document.title = input.title;
  document.documentElement.lang = input.locale === "en" ? "en" : "fa";
  document.documentElement.dir = input.locale === "en" ? "ltr" : "rtl";
  setMeta("name", "description", input.description);
  setMeta("name", "robots", input.robots ?? "index, follow");
  setLink("canonical", url);
  setLink("alternate", url, { hreflang: "fa-IR" });
  setMeta("property", "og:title", input.title);
  setMeta("property", "og:description", input.description);
  setMeta("property", "og:url", url);
  setMeta("property", "og:type", "website");
  setMeta("property", "og:locale", input.locale === "en" ? "en_US" : "fa_IR");
  setMeta("property", "og:image", `${ORIGIN}/og-image.png`);
  setMeta("name", "twitter:card", "summary_large_image");
  setMeta("name", "twitter:title", input.title);
  setMeta("name", "twitter:description", input.description);
  setMeta("name", "twitter:image", `${ORIGIN}/og-image.png`);

  for (const script of document.head.querySelectorAll('script[data-page-jsonld="1"]')) script.remove();
  for (const block of input.jsonLd ?? []) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.dataset.pageJsonld = "1";
    script.textContent = JSON.stringify(block);
    document.head.appendChild(script);
  }
}

export const seoForPanel = (): void => {
  applySeo({
    title: "پنل دستیار هوشمند | SK Team",
    description: "پنل خصوصی دستیار هوشمند SK Team.",
    path: "/chat",
    robots: "noindex, nofollow",
  });
};
