import { describe, expect, it } from "vitest";
import { MONITORING_STALE_AFTER_HOURS, splitActionableCount } from "./monitoringRoutes";

describe("monitoring actionability counters", () => {
  it("separates recent failures/orders from old unresolved rows", () => {
    expect(splitActionableCount(11, 2)).toEqual({ actionable: 2, stale: 9 });
    expect(splitActionableCount(7, 0)).toEqual({ actionable: 0, stale: 7 });
    expect(MONITORING_STALE_AFTER_HOURS).toBe(24);
  });

  it("bounds malformed counts rather than reporting negative values", () => {
    expect(splitActionableCount(3, 8)).toEqual({ actionable: 3, stale: 0 });
    expect(splitActionableCount(-1, -2)).toEqual({ actionable: 0, stale: 0 });
  });
});
