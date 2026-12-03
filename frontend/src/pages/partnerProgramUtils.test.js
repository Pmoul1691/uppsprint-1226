import { assignmentOptions, brokerageRoles, isBrokerageProgram, labelsFor, localDateKey, mentorMembers, normalizePartnerCodePrefix, partnerRoles, programPath, roleExplanationKey, shouldShowTrialPrompts } from "./partnerProgramUtils";

test("branding labels preserve defaults and organization overrides", () => {
  expect(labelsFor({ labels: { member: "Learner" } })).toEqual({
    member: "Learner", mentor: "Mentor", admin: "Admin", cohort: "Cohort",
  });
});

test("mentor home contract reads members, not students", () => {
  expect(mentorMembers({ members: [{ user_id: "m1", name: "Ari" }], students: [{ user_id: "wrong" }] })).toHaveLength(1);
});

test("legacy OneDay discovery keeps its route", () => {
  expect(programPath({ slug: "oneday" })).toBe("/oneday");
  expect(programPath({ slug: "north-star" })).toBe("/program/north-star");
});

test("assignment selectors are limited to selected cohort roster", () => {
  const options = assignmentOptions({ members: [
    { user_id: "mentor-1", role: "mentor" },
    { user_id: "member-1", role: "member" },
    { user_id: "member-2", role: "member" },
  ] });
  expect(options.mentors.map((x) => x.user_id)).toEqual(["mentor-1"]);
  expect(options.members.map((x) => x.user_id)).toEqual(["member-1", "member-2"]);
});

test("role handoff offers only descriptive partner roles", () => {
  expect(partnerRoles.map((role) => role.value)).toEqual(["member", "mentor", "admin"]);
  expect(roleExplanationKey("u1", "org1", "mentor")).toContain("u1:org1:mentor");
});

test("brokerage role labels avoid student language and use agent roles", () => {
  expect(isBrokerageProgram({ program_style: "brokerage" })).toBe(true);
  expect(brokerageRoles.map(({ title }) => title)).toEqual(["Agent", "Team Lead", "Leadership"]);
  expect(brokerageRoles.map(({ description }) => description).join(" ")).not.toMatch(/student/i);
});

test("execution summary date uses a local YYYY-MM-DD default", () => {
  expect(localDateKey(new Date(2025, 3, 9))).toBe("2025-04-09");
});

test("partner code normalization only fixes the known slug prefix", () => {
  expect(normalizePartnerCodePrefix("FULTON-GRACE-MEMBER-XyZ", "fulton-grace")).toBe("fulton-grace-MEMBER-XyZ");
  expect(normalizePartnerCodePrefix("north-star-MEMBER-XyZ", "fulton-grace")).toBe("north-star-MEMBER-XyZ");
  expect(normalizePartnerCodePrefix("FULTON-GRACE-MEMBER-XyZ")).toBe("FULTON-GRACE-MEMBER-XyZ");
});

test("funded brokerage Pro suppresses trial prompts without changing other partners", () => {
  expect(shouldShowTrialPrompts({ complimentary_pro: true })).toBe(false);
  expect(shouldShowTrialPrompts({ complimentary_pro: false })).toBe(true);
  expect(shouldShowTrialPrompts({ program_style: "partner" })).toBe(true);
});