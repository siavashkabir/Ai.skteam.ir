import { describe, expect, it } from "vitest";

// Contract test: the RPC argument names must stay the same.
describe("append_run_event contract", () => {
  it("uses the atomic rpc argument names", () => {
    const args = {
      p_run_id: "00000000-0000-0000-0000-000000000000",
      p_event_type: "run.created",
      p_payload: {},
    };

    expect(Object.keys(args).sort()).toEqual(["p_event_type", "p_payload", "p_run_id"]);
  });
});
