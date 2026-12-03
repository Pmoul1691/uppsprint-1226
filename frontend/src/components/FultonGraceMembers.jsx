import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/queryClient";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import { deferWithUndo } from '@/lib/undoableAction';
import AccessMembersTable from "@/components/shared/AccessMembersTable";

function FultonGraceRoleOptions() {
  return <><option value="member">Agent</option><option value="mentor">Team Lead</option><option value="admin">Leadership</option></>;
}

export default function FultonGraceMembers({ organizationId, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setError("");
    const [people, usage] = await Promise.all([
      authFetch(`/api/partner-organizations/${organizationId}/members`),
      authFetch(`/api/partner-organizations/${organizationId}/seats`),
    ]);
    if (!Array.isArray(people?.members) || typeof usage?.active_agents !== "number") throw new Error("Invalid member response");
    if (request === sequence.current) setData({ members: people.members, seats: usage });
  }, [organizationId]);
  useEffect(() => {
    setData(null);
    const refresh = () => load().catch(() => setError("Agent access could not be loaded."));
    refresh();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { ++sequence.current; window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [load]);
  const change = async (person, patch) => {
    if (patch.status === "removed" && !(await deferWithUndo(`${person.name} removed from Fulton Grace Focus.`))) return;
    setBusy(person.user_id); setError("");
    try {
      const result = await authFetch(`/api/partner-organizations/${organizationId}/members/${encodeURIComponent(person.user_id)}`, {
        method: "PATCH", body: JSON.stringify(patch),
      });
      if (result.actor_changed) { window.location.assign(isFultonGraceHost() ? "/" : "/app"); return; }
      window.dispatchEvent(new Event("fulton-grace-membership-changed"));
      onChanged?.();
      await load();
    } catch { setError("That change could not be saved. Try again."); }
    finally { setBusy(null); }
  };
  return <AccessMembersTable
    members={data?.members || null}
    seats={data?.seats}
    busyId={busy}
    error={error}
    onRetry={() => load().catch(() => setError("Agent access could not be loaded."))}
    onChange={change}
    RoleOptions={FultonGraceRoleOptions}
    title="Agent access"
    seatOverLimitMessage="Access stays open. Peter is notified of each new seat above 50."
    verifiedMemberCopy="Verified @fultongrace.com accounts join as Agents. Leadership manages roles and access."
    testId="fulton-grace-members"
  />;
}
