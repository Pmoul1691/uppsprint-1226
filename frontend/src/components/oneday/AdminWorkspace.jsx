import { useCallback, useEffect, useMemo, useState } from "react";
import { authFetch } from "@/lib/queryClient";
import AccountDeletionDialog from "@/components/admin/AccountDeletionDialog";

const list = (value, key) => Array.isArray(value) ? value : value?.[key] || [];
const idOf = (item) => item?.user_id || item?.id;
const nameOf = (item) => item?.name || item?.full_name || item?.email || idOf(item);

function ActionButton({ children, ...props }) {
  return <button {...props} className={`rounded-full px-4 py-2 text-sm font-semibold transition-transform hover:-translate-y-0.5 disabled:opacity-50 ${props.className || "bg-[var(--ink)] text-[var(--surface)]"}`}>{children}</button>;
}
function Notice({ text, error }) {
  return text ? <p role={error ? "alert" : "status"} className={`mt-3 text-sm ${error ? "text-[var(--status-error)]" : "text-[var(--accent)]"}`}>{text}</p> : null;
}

export default function AdminWorkspace({ user }) {
  const [cohorts, setCohorts] = useState(null);
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [roster, setRoster] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [addUser, setAddUser] = useState({ user_id: "", role: "student" });
  const [assignment, setAssignment] = useState({ mentor_id: "", student_id: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [monthlyCodes, setMonthlyCodes] = useState(null);
  const [copiedCode, setCopiedCode] = useState("");
  const [deletionMember, setDeletionMember] = useState(null);
  const isOwner = user?.oneday_is_owner === true;
  const selected = useMemo(() => cohorts?.find((cohort) => String(cohort.cohort_id || cohort.id) === String(selectedId)), [cohorts, selectedId]);
  const people = useMemo(() => members.filter((member) => idOf(member)), [members]);

  const loadBase = useCallback(async () => {
    setError("");
    try {
      const [cohortResult, memberResult, inviteResult] = await Promise.all([
        authFetch("/api/oneday/cohorts"), authFetch("/api/oneday/members"), authFetch("/api/oneday/mentor-invites"),
      ]);
      const nextCohorts = list(cohortResult, "cohorts");
      setCohorts(nextCohorts);
      setMembers(list(memberResult, "members"));
      setInvites(list(inviteResult, "invites"));
      setSelectedId((current) => current || (nextCohorts[0] ? String(nextCohorts[0].cohort_id || nextCohorts[0].id) : ""));
    } catch { setError("Some admin information could not be loaded."); }
  }, []);
  const loadCohort = useCallback(async () => {
    if (!selectedId) { setRoster([]); setAssignments([]); return; }
    try {
      const [rosterResult, assignmentResult] = await Promise.all([
        authFetch(`/api/oneday/cohorts/${selectedId}/roster`),
        authFetch(`/api/oneday/assignments?cohort_id=${selectedId}`),
      ]);
      setRoster(list(rosterResult, "members"));
      setAssignments(list(assignmentResult, "assignments"));
    } catch { setError("This cohort's roster could not be loaded."); }
  }, [selectedId]);
  useEffect(() => { loadBase(); }, [loadBase]);
  useEffect(() => {
    if (!isOwner) return;
    authFetch("/api/oneday/monthly-codes")
      .then(setMonthlyCodes)
      .catch(() => setError("Monthly access codes could not be loaded."));
  }, [isOwner]);
  useEffect(() => {
    const refresh = () => loadBase();
    window.addEventListener("oneday:admin-changed", refresh);
    return () => window.removeEventListener("oneday:admin-changed", refresh);
  }, [loadBase]);
  useEffect(() => { loadCohort(); }, [loadCohort]);
  const mutate = async (work, success) => {
    try {
      setError("");
      setNotice("");
      await work();
      setNotice(success);
      await Promise.all([loadBase(), loadCohort()]);
    } catch {
      setError("That change could not be saved. Nothing was changed.");
    }
  };
  const addToRoster = async (event) => {
    event.preventDefault();
    if (!selectedId || !addUser.user_id) return;
    const person = people.find((candidate) => idOf(candidate) === addUser.user_id);
    const role = person?.staff_role === "mentor" ? "mentor" : "student";
    await mutate(() => authFetch(`/api/oneday/cohorts/${selectedId}/roster`, { method: "POST", body: JSON.stringify({ user_id: addUser.user_id, role }) }), "Roster updated.");
    setAddUser({ user_id: "", role: "student" });
  };
  const removeFromRoster = (userId) => mutate(() => authFetch(`/api/oneday/cohorts/${selectedId}/roster/${userId}`, { method: "DELETE" }), "Member removed from roster.");
  const createAssignment = async (event) => {
    event.preventDefault();
    if (!selectedId || !assignment.mentor_id || !assignment.student_id) return;
    await mutate(() => authFetch("/api/oneday/assignments", { method: "POST", body: JSON.stringify({ cohort_id: selectedId, mentor_id: assignment.mentor_id, student_id: assignment.student_id }) }), "Mentor assignment saved.");
    setAssignment({ mentor_id: "", student_id: "" });
  };
  const removeAssignment = (id) => mutate(() => authFetch(`/api/oneday/assignments/${id}`, { method: "DELETE" }), "Mentor assignment removed.");
  const revokeInvite = (id) => mutate(() => authFetch(`/api/oneday/mentor-invites/${id}/revoke`, { method: "POST" }).then(loadBase), "Invitation revoked.");
  const rosterIds = new Set((roster || []).map(idOf));
  const availablePeople = people.filter((person) => !rosterIds.has(idOf(person)));
  const rosterMentors = (roster || []).filter((person) => person.role === "mentor");
  const rosterStudents = (roster || []).filter((person) => person.role === "student");
  const memberNames = new Map(people.map((person) => [idOf(person), nameOf(person)]));
  const copyMonthlyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(""), 2200);
    } catch {
      setError("That code could not be copied. Select it and copy it manually.");
    }
  };
  const getMemberDeletionPreview = useCallback(() => {
    if (!deletionMember) return Promise.resolve(null);
    return authFetch(`/api/oneday/members/${idOf(deletionMember)}/delete-preview`);
  }, [deletionMember]);
  const deleteMemberAccount = useCallback((body) => {
    if (!deletionMember) return Promise.reject(new Error("No member selected."));
    return authFetch(`/api/oneday/members/${idOf(deletionMember)}/delete`, { method: "POST", body: JSON.stringify(body) });
  }, [deletionMember]);
  const finishMemberDeletion = async () => {
    setDeletionMember(null);
    setNotice("Account deleted. The member was removed from OneDay operations.");
    await Promise.all([loadBase(), loadCohort()]);
  };

  return <div data-testid="admin-controls" className="space-y-6">
    {error && <Notice text={error} error />}
    {isOwner && <section data-testid="oneday-monthly-codes" className="rounded-[1.25rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7">
      <p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--accent)]">Owner access</p>
      <h2 className="mt-2 font-display text-2xl font-semibold">Monthly joining codes</h2>
      <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">Share the code that matches the person’s role. Each code accepts up to 200 people and changes automatically on the first of the month at midnight Central time.</p>
      {!monthlyCodes ? <div className="mt-5 h-28 animate-pulse rounded-xl bg-[var(--section-tint)]" /> : <div className="mt-5 grid gap-3 md:grid-cols-3">
        {monthlyCodes.codes?.map((item) => <article key={item.kind} className="rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4">
          <div className="flex items-center justify-between gap-3"><h3 className="font-display text-lg font-semibold capitalize">{item.kind}</h3><span className="text-xs text-[var(--text-secondary)]">{item.remaining_uses} left</span></div>
          <code data-testid={`monthly-code-${item.kind}`} className="mt-4 block overflow-x-auto rounded-lg bg-[var(--surface)] px-3 py-3 text-xs font-semibold text-[var(--ink)]">{item.code}</code>
          <button data-testid={`button-copy-monthly-${item.kind}`} type="button" onClick={() => copyMonthlyCode(item.code)} className="mt-3 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold text-[var(--ink)]">{copiedCode === item.code ? "Copied" : "Copy code"}</button>
        </article>)}
      </div>}
      {monthlyCodes?.expires_at && <p className="mt-4 text-xs text-[var(--text-light)]">Current period: {monthlyCodes.period} · Changes {new Date(monthlyCodes.expires_at).toLocaleString([], { timeZone: monthlyCodes.timezone, dateStyle: "medium", timeStyle: "short" })} Central</p>}
    </section>}
    <section className="rounded-[1.25rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-[var(--accent)]">Cohort operations</p><h2 className="mt-2 font-display text-2xl font-semibold">Roster and mentor assignments</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Choose a cohort, then keep the people and support relationships current.</p></div><label className="text-xs font-semibold text-[var(--text-secondary)]">Cohort<select aria-label="Select cohort" data-testid="select-cohort" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} className="mt-1 block min-w-48 rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2 text-sm"><option value="">Choose a cohort</option>{(cohorts || []).map((cohort) => <option key={cohort.cohort_id || cohort.id} value={cohort.cohort_id || cohort.id}>{cohort.name}</option>)}</select></label></div>
       {!selected ? <p className="mt-6 rounded-xl border border-dashed border-[var(--border-light)] p-7 text-center text-sm text-[var(--text-secondary)]">Create a cohort before adding people.</p> : <div className="mt-6 grid gap-7 lg:grid-cols-2">
         <div><h3 className="font-display text-lg font-semibold">Roster <span className="text-sm font-normal text-[var(--text-secondary)]">({roster?.length || 0})</span></h3><p className="mt-1 text-xs text-[var(--text-secondary)]">Remove only changes this cohort. Account deletion is a separate, permanent action.</p><form onSubmit={addToRoster} className="mt-3 flex flex-wrap gap-2"><label className="sr-only" htmlFor="roster-person">Person to add</label><select id="roster-person" data-testid="select-roster-person" value={addUser.user_id} onChange={(e) => setAddUser({ ...addUser, user_id: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2 text-sm"><option value="">Add a person</option>{availablePeople.map((person) => <option key={idOf(person)} value={idOf(person)}>{nameOf(person)} · {person.staff_role === "mentor" ? "mentor" : "student"}</option>)}</select><ActionButton data-testid="button-add-roster">Add</ActionButton></form>{roster === null ? <div className="mt-4 h-20 animate-pulse rounded-lg bg-[var(--section-tint)]" /> : roster.length ? <div className="mt-4 space-y-2">{roster.map((person) => <div key={idOf(person)} data-testid={`roster-member-${idOf(person)}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--section-tint)] px-3 py-2 text-sm"><span>{nameOf(person)} <span className="text-xs text-[var(--text-secondary)]">{person.role || ""}</span></span><span className="flex items-center gap-3"><button type="button" data-testid={`button-remove-roster-${idOf(person)}`} onClick={() => removeFromRoster(idOf(person))} className="text-xs font-semibold text-[var(--status-error)]">Remove</button><button type="button" data-testid={`button-delete-account-${idOf(person)}`} onClick={() => setDeletionMember(person)} className="text-xs font-semibold text-[var(--status-error)]/80 underline underline-offset-2">Delete account</button></span></div>)}</div> : <p className="mt-4 rounded-lg border border-dashed border-[var(--border-light)] p-5 text-center text-sm text-[var(--text-secondary)]">No one is on this roster yet.</p>}</div>
        <div><h3 className="font-display text-lg font-semibold">Mentor assignments <span className="text-sm font-normal text-[var(--text-secondary)]">({assignments?.length || 0})</span></h3><form onSubmit={createAssignment} className="mt-3 grid gap-2"><label className="sr-only" htmlFor="assignment-mentor">Mentor</label><select id="assignment-mentor" data-testid="select-assignment-mentor" value={assignment.mentor_id} onChange={(e) => setAssignment({ ...assignment, mentor_id: e.target.value })} className="rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2 text-sm"><option value="">Choose mentor</option>{rosterMentors.map((person) => <option key={idOf(person)} value={idOf(person)}>{nameOf(person)}</option>)}</select><label className="sr-only" htmlFor="assignment-student">Student</label><select id="assignment-student" data-testid="select-assignment-student" value={assignment.student_id} onChange={(e) => setAssignment({ ...assignment, student_id: e.target.value })} className="rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2 text-sm"><option value="">Choose student</option>{rosterStudents.map((person) => <option key={idOf(person)} value={idOf(person)}>{nameOf(person)}</option>)}</select><ActionButton data-testid="button-create-assignment">Assign mentor</ActionButton></form>{assignments === null ? <div className="mt-4 h-20 animate-pulse rounded-lg bg-[var(--section-tint)]" /> : assignments.length ? <div className="mt-4 space-y-2">{assignments.map((item) => <div key={item.assignment_id || item.id} data-testid={`assignment-${item.assignment_id || item.id}`} className="flex items-center justify-between rounded-lg bg-[var(--section-tint)] px-3 py-2 text-sm"><span>{memberNames.get(item.mentor_id) || item.mentor_id} → {memberNames.get(item.student_id) || item.student_id}</span><button type="button" data-testid={`button-remove-assignment-${item.assignment_id || item.id}`} onClick={() => removeAssignment(item.assignment_id || item.id)} className="text-xs font-semibold text-[var(--status-error)]">Remove</button></div>)}</div> : <p className="mt-4 rounded-lg border border-dashed border-[var(--border-light)] p-5 text-center text-sm text-[var(--text-secondary)]">No mentor assignments yet.</p>}</div>
      </div>}
      <Notice text={notice} />
    </section>
    <section className="rounded-[1.25rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7"><h2 className="font-display text-xl font-semibold">Mentor invitations</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Revoke links that should no longer be used.</p>{invites.length ? <div className="mt-4 space-y-2">{invites.map((invite) => <div key={invite.invite_id || invite.id} data-testid={`invite-${invite.invite_id || invite.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--section-tint)] px-3 py-3 text-sm"><span><strong>{invite.status || (invite.revoked_at ? "revoked" : "active")}</strong>{invite.expires_at && <span className="ml-2 text-xs text-[var(--text-secondary)]">expires {new Date(invite.expires_at).toLocaleDateString()}</span>}</span>{invite.status !== "revoked" && !invite.revoked_at && <ActionButton data-testid={`button-revoke-invite-${invite.invite_id || invite.id}`} onClick={() => revokeInvite(invite.invite_id || invite.id)} className="border border-[var(--border-light)] text-[var(--ink)]">Revoke</ActionButton>}</div>)}</div> : <p className="mt-5 rounded-lg border border-dashed border-[var(--border-light)] p-6 text-center text-sm text-[var(--text-secondary)]">No mentor invitations yet.</p>}</section>
     {deletionMember && <AccountDeletionDialog user={deletionMember} getPreview={getMemberDeletionPreview} deleteAccount={deleteMemberAccount} onDeleted={finishMemberDeletion} onClose={() => setDeletionMember(null)} />}
   </div>;
}