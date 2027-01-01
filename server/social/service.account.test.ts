import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { getActiveAccount } from "./service";

function serviceWithAccountRead(result: { data: unknown; error: unknown }) {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => result,
  };
  return { from: () => query } as never;
}

describe("Instagram account reads", () => {
  it("raises an explicit database error instead of returning a missing account", async () => {
    await expect(getActiveAccount(
      serviceWithAccountRead({ data: null, error: { code: "42P01" } }),
      "123e4567-e89b-12d3-a456-426614174000",
    )).rejects.toMatchObject({ status: 502, code: "INSTAGRAM_ACCOUNT_READ_FAILED" });
  });

  it("returns null only when the query succeeds and no active account exists", async () => {
    await expect(getActiveAccount(
      serviceWithAccountRead({ data: null, error: null }),
      "123e4567-e89b-12d3-a456-426614174000",
    )).resolves.toBeNull();
  });
});
