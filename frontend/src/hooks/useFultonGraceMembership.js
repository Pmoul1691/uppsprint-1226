import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/queryClient";

const organizationList = (result) => Array.isArray(result) ? result : result?.organizations || [];
const isEligibleMembership = (membership) => {
  if (!membership || membership.active === false) return false;
  const status = String(membership.status || membership.membership_status || "").toLowerCase();
  return !status || status === "active";
};

export default function useFultonGraceMembership(user, enabled = false) {
  const userId = user?.user_id || user?.id || null;
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState({ userId: null, attempt: -1, status: "idle", organization: null, membership: null });

  useEffect(() => {
    let cancelled = false;
    let sequence = 0;
    if (!enabled || !userId) {
      setRecord({ userId, attempt, status: "idle", organization: null, membership: null });
      return () => { cancelled = true; };
    }
    setRecord({ userId, attempt, status: "loading", organization: null, membership: null });
    const refresh = () => {
      const request = ++sequence;
      return authFetch("/api/partner-organizations/mine")
      .then((result) => {
        if (cancelled || request !== sequence) return;
        const found = organizationList(result).find((entry) => entry?.organization?.slug === "fulton-grace");
        const membership = found?.membership || null;
        const organization = isEligibleMembership(membership)
          ? {
            ...found.organization,
            slug: "fulton-grace",
            name: "Fulton Grace Focus",
            program_style: "brokerage",
            primary_color: "#043B87",
            logo_url: "/brands/fulton-grace-focus-logo.png",
            complimentary_pro: true,
          }
          : null;
        setRecord({ userId, attempt, status: organization ? "member" : "nonmember", organization, membership: organization ? membership : null });
      })
      .catch(() => {
        if (!cancelled && request === sequence) setRecord({ userId, attempt, status: "error", organization: null, membership: null });
      });
    };
    refresh();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("fulton-grace-membership-changed", refresh);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("fulton-grace-membership-changed", refresh);
    };
  }, [enabled, userId, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const current = enabled && userId && record.userId === userId && record.attempt === attempt;
  return {
    status: current ? record.status : enabled && userId ? "loading" : "idle",
    organization: current ? record.organization : null,
    membership: current ? record.membership : null,
    retry,
  };
}
