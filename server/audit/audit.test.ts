import { describe, expect, it } from "vitest";
import { redactAuditMetadata } from "./audit";

describe("audit redaction", () => {
  it("redacts secrets recursively", () => {
    expect(
      redactAuditMetadata({
        apiKey: "secret",
        nested: { password: "password", safe: "value" },
      }),
    ).toEqual({
      apiKey: "[REDACTED]",
      nested: { password: "[REDACTED]", safe: "value" },
    });
  });

  it("limits long strings", () => {
    const result = redactAuditMetadata({ message: "a".repeat(3_000) }) as { message: string };
    expect(result.message.length).toBe(2_000);
  });
});
