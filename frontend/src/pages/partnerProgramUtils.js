export const fallbackLabels = { member: "Member", mentor: "Mentor", admin: "Admin", cohort: "Cohort" };
export const labelsFor = (org) => ({ ...fallbackLabels, ...(org?.labels || {}) });
export const list = (data, key) => Array.isArray(data) ? data : data?.[key] || [];
export const mentorMembers = (data) => list(data, "members");
export const rosterPeople = (roster) => list(roster, "members");
export const assignmentOptions = (roster) => ({
  mentors: rosterPeople(roster).filter((person) => person.role === "mentor"),
  members: rosterPeople(roster).filter((person) => person.role === "member"),
});
export const programPath = (organization) => organization?.slug === "oneday" ? "/oneday" : `/program/${organization?.slug}`;

export const partnerRoles = [
  { value: "member", title: "Student or member", description: "I am here to make Commitments and move my work forward." },
  { value: "mentor", title: "Mentor", description: "I support members with useful questions and next steps." },
  { value: "admin", title: "Administrator", description: "I help care for this partner program." },
];

export const partnerRoleHandoffKey = "upsprint-partner-role";
export const rememberPartnerRole = (role) => {
  if (!partnerRoles.some((item) => item.value === role)) return;
  try { localStorage.setItem(partnerRoleHandoffKey, role); } catch (_) {}
};
export const readPartnerRole = () => {
  try {
    const role = localStorage.getItem(partnerRoleHandoffKey);
    return partnerRoles.some((item) => item.value === role) ? role : "";
  } catch (_) { return ""; }
};
export const roleExplanationKey = (userId, organizationId, role) =>
  `upsprint-partner-explanation:${userId || "unknown"}:${organizationId || "unknown"}:${role}`;

export const isBrokerageProgram = (org) => org?.program_style === "brokerage";
export const shouldShowTrialPrompts = (org) => org?.complimentary_pro !== true;
export const brokerageRoles = [
  { value: "member", title: "Agent", description: "I’m here to make room for the work that grows my business." },
  { value: "mentor", title: "Team Lead", description: "I help agents choose clear next steps and follow through." },
  { value: "admin", title: "Leadership", description: "I support the people and practices across our brokerage." },
];

export const localDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const normalizePartnerCodePrefix = (value, slug = "") => {
  const code = String(value || "").trim();
  if (!slug) return code;
  const prefix = `${slug}-`;
  return code.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    ? `${prefix}${code.slice(prefix.length)}`
    : code;
};