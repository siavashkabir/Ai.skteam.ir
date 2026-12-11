/**
 * Known AI providers: base URL, model-list path and auth style.
 *
 * The catalog is the "internal list" the admin picks from when auto-detection cannot be sure.
 * A preset never carries a secret; it only says where a key may be sent.
 */
export type AuthType = "bearer" | "x-api-key" | "query-key";

export type ProviderPreset = {
  slug: string;
  name: string;
  displayName: string;
  /** OpenAI-compatible base URL, or the API root when `apiType` is not openai. */
  endpoint: string;
  apiType: string;
  modelsPath: string;
  authType: AuthType;
  /** Extra headers the vendor requires (never contains a secret). */
  extraHeaders?: Record<string, string>;
  /** Unambiguous prefixes of the vendor's API keys. Empty means "cannot identify". */
  keyPrefixes: string[];
  docsUrl: string;
  /** Known to work with the panel's OpenAI-compatible chat client. */
  chatCompatible: boolean;
  note?: string;
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    slug: "openai", name: "OpenAI", displayName: "OpenAI", endpoint: "https://api.openai.com/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["sk-proj-"], docsUrl: "https://platform.openai.com/api-keys", chatCompatible: true,
  },
  {
    slug: "anthropic", name: "Anthropic", displayName: "Anthropic (Claude)", endpoint: "https://api.anthropic.com/v1",
    apiType: "anthropic", modelsPath: "/models", authType: "x-api-key",
    extraHeaders: { "anthropic-version": "2023-06-01" },
    keyPrefixes: ["sk-ant-"], docsUrl: "https://console.anthropic.com/settings/keys", chatCompatible: false,
    note: "خروجی چت این سرویس با کلاینت فعلی سازگار نیست؛ برای فهرست مدل و اتصال آینده نگه داشته می‌شود.",
  },
  {
    slug: "google", name: "Google", displayName: "Google Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta",
    apiType: "gemini", modelsPath: "/models", authType: "query-key",
    keyPrefixes: ["AIza"], docsUrl: "https://aistudio.google.com/app/apikey", chatCompatible: false,
  },
  {
    slug: "groq", name: "Groq", displayName: "Groq", endpoint: "https://api.groq.com/openai/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["gsk_"], docsUrl: "https://console.groq.com/keys", chatCompatible: true,
  },
  {
    slug: "deepseek", name: "DeepSeek", displayName: "DeepSeek", endpoint: "https://api.deepseek.com/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://platform.deepseek.com/api_keys", chatCompatible: true,
  },
  {
    slug: "mistral", name: "Mistral", displayName: "Mistral", endpoint: "https://api.mistral.ai/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://console.mistral.ai/api-keys", chatCompatible: true,
  },
  {
    slug: "openrouter", name: "OpenRouter", displayName: "OpenRouter", endpoint: "https://openrouter.ai/api/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["sk-or-"], docsUrl: "https://openrouter.ai/keys", chatCompatible: true,
  },
  {
    slug: "together", name: "Together", displayName: "Together AI", endpoint: "https://api.together.xyz/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://api.together.ai/settings/api-keys", chatCompatible: true,
  },
  {
    slug: "fireworks", name: "Fireworks", displayName: "Fireworks AI", endpoint: "https://api.fireworks.ai/inference/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["fw_"], docsUrl: "https://fireworks.ai/account/api-keys", chatCompatible: true,
  },
  {
    slug: "xai", name: "xAI", displayName: "xAI (Grok)", endpoint: "https://api.x.ai/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["xai-"], docsUrl: "https://console.x.ai", chatCompatible: true,
  },
  {
    slug: "cerebras", name: "Cerebras", displayName: "Cerebras", endpoint: "https://api.cerebras.ai/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["csk-"], docsUrl: "https://cloud.cerebras.ai", chatCompatible: true,
  },
  {
    slug: "sambanova", name: "SambaNova", displayName: "SambaNova", endpoint: "https://api.sambanova.ai/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://cloud.sambanova.ai/apis", chatCompatible: true,
  },
  {
    slug: "huggingface", name: "HuggingFace", displayName: "Hugging Face Router", endpoint: "https://router.huggingface.co/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["hf_"], docsUrl: "https://huggingface.co/settings/tokens", chatCompatible: true,
  },
  {
    slug: "novita", name: "Novita", displayName: "Novita AI", endpoint: "https://api.novita.ai/v3/openai",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://novita.ai/settings/key-management", chatCompatible: true,
  },
  {
    slug: "siliconflow", name: "SiliconFlow", displayName: "SiliconFlow", endpoint: "https://api.siliconflow.com/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://cloud.siliconflow.com/account/ak", chatCompatible: true,
  },
  {
    slug: "perplexity", name: "Perplexity", displayName: "Perplexity", endpoint: "https://api.perplexity.ai",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: ["pplx-"], docsUrl: "https://www.perplexity.ai/settings/api", chatCompatible: true,
  },
  {
    slug: "moonshot", name: "Moonshot", displayName: "Moonshot (Kimi)", endpoint: "https://api.moonshot.cn/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://platform.moonshot.cn/console/api-keys", chatCompatible: true,
  },
  {
    slug: "zhipu", name: "Zhipu", displayName: "Zhipu (GLM)", endpoint: "https://open.bigmodel.cn/api/paas/v4",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://open.bigmodel.cn/usercenter/apikeys", chatCompatible: true,
  },
  {
    slug: "apinex", name: "Apinex", displayName: "Apinex", endpoint: "https://api.apinex.bond/v1",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://apinex.bond", chatCompatible: true,
  },
  {
    slug: "cloudflare", name: "Cloudflare", displayName: "Cloudflare Workers AI", endpoint: "",
    apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
    keyPrefixes: [], docsUrl: "https://dash.cloudflare.com/profile/api-tokens", chatCompatible: true,
    note: "آدرس به شناسه حساب نیاز دارد: https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1",
  },
];

export function presetBySlug(slug: string): ProviderPreset | null {
  return PROVIDER_PRESETS.find(preset => preset.slug === slug) ?? null;
}

/**
 * Providers whose key prefix matches this key, in a stable order.
 *
 * Only an UNAMBIGUOUS prefix counts. A generic `sk-` key can belong to many vendors, so the key is
 * never sent to a guess: the admin picks the provider from the list instead.
 */
export function presetsForKey(apiKey: string): ProviderPreset[] {
  const key = apiKey.trim();
  if (key.length < 8) return [];
  const matches = PROVIDER_PRESETS.filter(preset =>
    preset.keyPrefixes.some(prefix => key.startsWith(prefix) && prefix !== "sk-"),
  );
  // Longest prefix first: `sk-proj-` beats a shorter rule if both ever exist.
  return matches.sort((a, b) => Math.max(...b.keyPrefixes.map(p => p.length)) - Math.max(...a.keyPrefixes.map(p => p.length)));
}

/** Human hint shown under the key field; never decides where the key goes. */
export function keyHint(apiKey: string): "ambiguous" | "unknown" | "matched" {
  const key = apiKey.trim();
  if (!key) return "unknown";
  if (presetsForKey(key).length > 0) return "matched";
  if (key.startsWith("sk-")) return "ambiguous";
  return "unknown";
}

export function publicPreset(preset: ProviderPreset) {
  return {
    slug: preset.slug,
    name: preset.name,
    displayName: preset.displayName,
    endpoint: preset.endpoint,
    apiType: preset.apiType,
    authType: preset.authType,
    docsUrl: preset.docsUrl,
    chatCompatible: preset.chatCompatible,
    note: preset.note ?? null,
  };
}
