export type IntegrationProvider = "github" | "gitlab" | "supabase" | "turso";

export type IntegrationConfig = {
  id: string;
  provider: IntegrationProvider;
  label: string;
  secret: string;
  config: Record<string, unknown>;
};

export type IntegrationTestResult = {
  ok: boolean;
  account?: string;
  message?: string;
  metadata?: Record<string, unknown>;
};

export interface IntegrationAdapter {
  test(config: IntegrationConfig): Promise<IntegrationTestResult>;
}
