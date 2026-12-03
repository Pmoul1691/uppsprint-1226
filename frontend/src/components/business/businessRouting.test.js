import {
  applicableSections,
  inviteRedirectTarget,
  shouldRequireBusinessSetup,
} from "./businessRouting";

describe("business setup and invite routing", () => {
  test("shows cumulative setup sections by account level", () => {
    expect(applicableSections("group")).toEqual({ organization: false, teams: false, groups: true });
    expect(applicableSections("team")).toEqual({ organization: false, teams: true, groups: true });
    expect(applicableSections("organization")).toEqual({ organization: true, teams: true, groups: true });
  });

  test("only a billing owner is gated for incomplete setup", () => {
    expect(shouldRequireBusinessSetup({ account_level: "team", is_account_owner: true, business_setup_required: true })).toBe(true);
    expect(shouldRequireBusinessSetup({ account_level: "team", is_account_owner: false, business_setup_required: true })).toBe(false);
    expect(shouldRequireBusinessSetup({ account_level: "individual", is_account_owner: true, business_setup_required: true })).toBe(false);
  });

  test("invite destination defaults safely and respects owner state", () => {
    expect(inviteRedirectTarget(null)).toBe("/app");
    expect(inviteRedirectTarget({ account_level: "organization", is_account_owner: true, business_setup_required: true })).toBe("/business/setup");
    expect(inviteRedirectTarget({ account_level: "organization", is_account_owner: true, business_setup_complete: true })).toBe("/business");
    expect(inviteRedirectTarget({ account_level: "team", is_account_owner: false })).toBe("/app");
  });
});