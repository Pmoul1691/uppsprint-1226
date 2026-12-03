export const levelRank = { group: 1, team: 2, organization: 3 };

export function normalizeLevel(level) {
  const value = String(level || "").toLowerCase();
  return ["group", "team", "organization"].includes(value) ? value : null;
}

export function isBusinessOwner(user) {
  if (!user || !normalizeLevel(user.account_level)) return false;
  return user.is_account_owner === true;
}

export function shouldRequireBusinessSetup(user) {
  return isBusinessOwner(user) && user.business_setup_required === true && user.business_setup_complete !== true;
}

export function inviteRedirectTarget(user) {
  if (!user) return "/app";
  if (shouldRequireBusinessSetup(user)) return "/business/setup";
  if (isBusinessOwner(user) && user.business_setup_complete === true) return "/business";
  return "/app";
}

export function applicableSections(level) {
  const rank = levelRank[normalizeLevel(level)] || 1;
  return {
    organization: rank >= 3,
    teams: rank >= 2,
    groups: rank >= 1,
  };
}
