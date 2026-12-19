import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

describe("live coding tables migration", () => {
  const sql = readFileSync(path.join(root, "supabase/migrations/20261219_1300_coding_table_grants.sql"), "utf8");

  it("grants table privileges to authenticated for the coding tables and removes anon access", () => {
    for (const table of ["coding_runs", "coding_agent_runs", "coding_approvals", "member_turso"]) {
      expect(sql).toMatch(new RegExp(`grant select, insert, update, delete on table public\\.${table} to authenticated`, "i"));
      expect(sql).toMatch(new RegExp(`revoke all on table public\\.${table} from anon`, "i"));
    }
  });

  it("keeps owner-only RLS policies on the coding and Turso tables", () => {
    for (const table of ["coding_runs", "coding_agent_runs", "coding_approvals", "member_turso"]) {
      expect(sql).toMatch(new RegExp(`on public\\.${table}\\n\\s+for all to authenticated\\n\\s+using \\(auth\\.uid\\(\\) = owner_id\\)\\n\\s+with check \\(auth\\.uid\\(\\) = owner_id\\)`, "i"));
    }
  });
});
