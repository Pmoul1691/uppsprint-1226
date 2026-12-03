import { useEffect, useState } from "react";
import { authFetch } from "@/lib/queryClient";

export default function useActivePartnerBrand(user, disabled = false) {
  const userId = user?.user_id || user?.id || null;
  const [record, setRecord] = useState({ userId: null, organization: null });

  useEffect(() => {
    let cancelled = false;
    if (!userId || disabled) {
      setRecord({ userId, organization: null });
      return () => { cancelled = true; };
    }
    setRecord({ userId, organization: null });
    authFetch("/api/partner-organizations/active-brand")
      .then((result) => {
        if (cancelled) return;
        const org = result?.organization;
        setRecord({
          userId,
          organization: org?.program_style === "brokerage" ? org : null,
        });
      })
      .catch(() => {
        if (!cancelled) setRecord({ userId, organization: null });
      });
    return () => { cancelled = true; };
  }, [userId, disabled]);

  return record.userId === userId && !disabled ? record.organization : null;
}
