import { describe, expect, it } from "vitest";
import { targetOf } from "./searchTarget";

describe("search target", () => {
  it("opens a conversation in the chat page", () => {
    expect(targetOf({ id: "1", title: "t", snippet: "s", kind: "message", target: "chat", targetId: "c1" })).toEqual({ view: "chat", id: "c1" });
  });

  it("opens an admin tab for a model or a member", () => {
    expect(targetOf({ id: "1", title: "t", snippet: "s", kind: "member", target: "admin", targetId: "members" })).toEqual({ view: "admin", id: "members" });
  });

  it("opens the events page for an admin event", () => {
    expect(targetOf({ id: "1", title: "t", snippet: "s", kind: "event", target: "events" })).toEqual({ view: "events" });
  });

  it("opens the help page for an error code", () => {
    expect(targetOf({ id: "1", title: "t", snippet: "s", kind: "error", target: "help" })).toEqual({ view: "help" });
  });
});
