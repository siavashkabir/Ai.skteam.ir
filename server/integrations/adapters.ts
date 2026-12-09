import type { IntegrationAdapter, IntegrationConfig, IntegrationTestResult } from "./types";

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

async function jsonResponse(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

const github: IntegrationAdapter = {
  async test(input: IntegrationConfig): Promise<IntegrationTestResult> {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${input.secret}`,
        "User-Agent": "SK-Team-Agent",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    const data = await jsonResponse(response);
    return {
      ok: response.ok,
      account: stringValue(data.login),
      message: response.ok ? "GITHUB_CONNECTED" : stringValue(data.message, `GITHUB_${response.status}`),
    };
  },
};

const gitlab: IntegrationAdapter = {
  async test(input: IntegrationConfig): Promise<IntegrationTestResult> {
    const baseUrl = stringValue(input.config.baseUrl, "https://gitlab.com").replace(/\/+$/, "");
    const response = await fetch(`${baseUrl}/api/v4/user`, {
      headers: { "PRIVATE-TOKEN": input.secret },
    });
    const data = await jsonResponse(response);
    return {
      ok: response.ok,
      account: stringValue(data.username) || stringValue(data.name),
      message: response.ok ? "GITLAB_CONNECTED" : stringValue(data.message, `GITLAB_${response.status}`),
    };
  },
};

const supabase: IntegrationAdapter = {
  async test(input: IntegrationConfig): Promise<IntegrationTestResult> {
    const projectUrl = stringValue(input.config.projectUrl).replace(/\/+$/, "");
    if (!projectUrl.startsWith("https://")) {
      return { ok: false, message: "INVALID_SUPABASE_URL" };
    }

    const response = await fetch(`${projectUrl}/rest/v1/`, {
      headers: {
        apikey: input.secret,
        Authorization: `Bearer ${input.secret}`,
      },
    });

    return {
      ok: response.ok,
      message: response.ok ? "SUPABASE_CONNECTED" : `SUPABASE_${response.status}`,
    };
  },
};

const turso: IntegrationAdapter = {
  async test(input: IntegrationConfig): Promise<IntegrationTestResult> {
    const databaseUrl = stringValue(input.config.databaseUrl)
      .replace(/^libsql:\/\//, "https://")
      .replace(/\/+$/, "");
    if (!databaseUrl.startsWith("https://")) {
      return { ok: false, message: "INVALID_TURSO_URL" };
    }

    const response = await fetch(`${databaseUrl}/v2/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          { type: "execute", stmt: { sql: "select 1 as ok" } },
          { type: "close" },
        ],
      }),
    });

    return {
      ok: response.ok,
      message: response.ok ? "TURSO_CONNECTED" : `TURSO_${response.status}`,
    };
  },
};

export const integrationAdapters = { github, gitlab, supabase, turso } satisfies Record<
  string,
  IntegrationAdapter
>;

export function getIntegrationAdapter(provider: string): IntegrationAdapter | null {
  return integrationAdapters[provider as keyof typeof integrationAdapters] ?? null;
}
