import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MemberQuotaPanel from "./MemberQuotaPanel";
import { closeQuota, isQuotaOpen, openQuota } from "./quotaPanel";

describe("member quota panel", () => {
  it("opens with ONE tap and stays open on the same member", () => {
    const first = openQuota(null, "member-1");
    expect(isQuotaOpen(first, "member-1")).toBe(true);
    // A second tap on the same button must not close or drop it.
    expect(openQuota(first, "member-1")).toBe(first);
    // Choosing another member switches the panel in one tap too.
    expect(openQuota(first, "member-2")).toBe("member-2");
    expect(closeQuota()).toBeNull();
  });

  it("renders the quota form of the tapped member, not an empty box", () => {
    const html = renderToStaticMarkup(<MemberQuotaPanel memberId="member-1" language="fa" onClose={() => undefined} />);
    expect(html).toContain('data-quota-member="member-1"');
    expect(html).toContain("سهمیهٔ این عضو");
    expect(html).toContain("سهمیه و معافیت");
    expect(html).toContain("ذخیره سهمیه");
    // A way out is always on screen.
    expect(html).toContain("بستن سهمیه");
  });

  it("speaks the panel language of the admin card", () => {
    const html = renderToStaticMarkup(<MemberQuotaPanel memberId="member-1" language="en" onClose={() => undefined} />);
    expect(html).toContain("This member&#x27;s quota");
    expect(html).toContain("Save quota");
  });
});
