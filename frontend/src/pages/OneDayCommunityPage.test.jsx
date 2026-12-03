jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
// These tests cover role/payload helpers, not LiveKit's browser-only transport.
jest.mock('../components/groups/WorkspaceRoomWelcome', () => () => null);

import { buildHelpRequestPayload, getOneDayRole } from "./OneDayCommunityPage";

describe("OneDay role surfaces", () => {
  test("routes students to the student surface", () => {
    expect(getOneDayRole({ oneday_cohort_member: true })).toBe("student");
  });

  test("routes mentors to the mentor surface", () => {
    expect(getOneDayRole({ oneday_cohort_member: true, oneday_is_mentor: true })).toBe("mentor");
  });

  test("keeps legacy mentor records on the mentor surface", () => {
    expect(getOneDayRole({ oneday_cohort_member: true, oneday_role: "mentor" })).toBe("mentor");
    expect(getOneDayRole({
      oneday_cohort_member: true,
      oneday_role: "admin",
      oneday_staff_role: "mentor",
    })).toBe("mentor");
  });

  test("routes admins to the admin surface", () => {
    expect(getOneDayRole({ oneday_cohort_member: true, oneday_is_admin: true })).toBe("admin");
  });
});

describe("OneDay mutation contracts", () => {
  test("creates a trimmed help request payload", () => {
    expect(buildHelpRequestPayload("  I need help with my next step  ")).toEqual({ message: "I need help with my next step" });
  });

  test("does not expose staff fields in a student help request", () => {
    expect(buildHelpRequestPayload("Could we talk?")).toEqual({ message: "Could we talk?" });
  });
});