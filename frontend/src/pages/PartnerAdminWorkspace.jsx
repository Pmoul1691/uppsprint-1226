import { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, LockKeyhole, RefreshCw, Save, Trash2 } from "lucide-react";
import { authFetch } from "@/lib/queryClient";
import { buildShareInvite, shareInvite } from "@/lib/shareApp";
import FultonGraceMembers from "@/components/FultonGraceMembers";
import { assignmentOptions, isBrokerageProgram, labelsFor, list, rosterPeople } from "./partnerProgramUtils";
import { deferWithUndo } from '@/lib/undoableAction';
import { useSiteBrand } from "@/context/SiteBrandContext";
import { brandForOrganization, siteBrandStyle } from "@/lib/siteBrand";
import { LeaderTable } from "@/components/shared/Stage1Components";

const Panel = ({ children, className = "", ...props }) => <section {...props} className={`rounded-[1.35rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7 ${className}`}>{children}</section>;
const Button = ({ children, className = "", ...props }) => <button {...props} className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${className}`}>{children}</button>;
const Notice = ({ text, error }) => text ? <p role={error ? "alert" : "status"} className={`mt-3 text-sm ${error ? "text-[var(--status-error)]" : "text-[var(--accent)]"}`}>{text}</p> : null;

// `friendlyEmpty` (one-screen Today Team panel): an encouraging empty state
// with an Invite agents button instead of the bare "No agents" line.
export function TeamEmptyState({ org }) {
  const [status, setStatus] = useState("");
  const invite = async () => {
    const program = org?.slug === "fulton-grace" ? "fulton-grace" : null;
    const result = await shareInvite(buildShareInvite({ program }));
    setStatus(result === "copied" ? "Invite link copied." : result === "failed" ? "Sharing isn’t available here. Copy the address from your browser instead." : "");
  };
  return <div className="mt-5 rounded-xl bg-[var(--section-tint)] p-5" data-testid="team-empty-state">
    <p className="font-semibold text-[var(--ink)]">Your team starts here.</p>
    <p className="mt-1 text-sm text-[var(--text-secondary)]">Invite your agents. Once they join, you’ll see who’s sprinting and what they’ve finished.</p>
    <button type="button" onClick={invite} className="mt-3 min-h-11 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white" data-testid="team-invite-agents">Invite agents</button>
    {status && <p role="status" className="mt-2 text-sm text-[var(--text-secondary)]">{status}</p>}
  </div>;
}

export function BrokerageExecutionSummary({ org, friendlyEmpty = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setError("");
      setData(null);
      const result = await authFetch(`/api/partner-organizations/${org.organization_id}/execution-summary`);
      setData(result || { agents: [] });
    } catch {
      setError("Agent activity could not be loaded.");
    }
  }, [org.organization_id]);
  useEffect(() => { load(); }, [load]);
  if (!isBrokerageProgram(org)) return null;
  return <Panel className="mt-5" data-testid="brokerage-execution-summary">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-[.14em] text-[var(--accent)]">{org.name}</p><h2 className="mt-1 font-display text-xl font-semibold">Agent follow-through</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Today’s Commitments and this week’s activity, by agent.</p></div>
      {data?.week_start && <p className="text-xs text-[var(--text-secondary)]">Week of {new Date(`${data.week_start}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>}
    </div>
    {error ? <><Notice text={error} error /><Button onClick={load} className="mt-3 border border-[var(--border-light)] text-[var(--ink)]">Try again</Button></> :
       data === null ? <div aria-label="Loading agent activity" className="mt-5 h-28 rounded-xl bg-[var(--section-tint)]" /> :
      !data?.agents?.length ? (friendlyEmpty ? <TeamEmptyState org={org} /> : <p className="mt-5 rounded-lg border border-dashed border-[var(--border-light)] p-5 text-sm text-[var(--text-secondary)]">No agents to show yet.</p>) :
       <div className="mt-5">
         <LeaderTable
           columns={[
             { key: "agent", label: "Agent", render: (agent) => <span className="font-semibold">{agent.name || "Agent"}</span> },
             { key: "commitments", label: "Today", render: (agent) => agent.commitments?.length ? <ul className="space-y-1">{agent.commitments.map((item) => <li key={item.id} className="flex min-w-48 items-start gap-2 text-sm"><span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.completed ? "bg-[var(--text-light)]" : "bg-[var(--accent)]"}`} /><span className={item.completed ? "text-[var(--text-secondary)] line-through" : ""}>{item.title}</span></li>)}</ul> : <span className="text-sm text-[var(--text-light)]">No Commitments today</span> },
             { key: "week", label: "This week", render: (agent) => <span className="text-sm leading-6 text-[var(--text-secondary)]">{Number(agent.week?.completed_sprints || 0)} Sprints · {Number(agent.week?.completed_commitments || 0)} Commitments completed</span> },
           ]}
           rows={data.agents}
           getKey={(agent) => agent.user_id}
           rowTestId={(agent) => `agent-follow-through-${agent.user_id}`}
         />
       </div>}
  </Panel>;
}

export default function PartnerAdminWorkspace({ org, friendlyEmpty = false }) {
  const baseBrand = useSiteBrand();
  const workspaceBrand = brandForOrganization(org, baseBrand);
  const emailAccess = org.slug === "fulton-grace";
  const [memberVersion, setMemberVersion] = useState(0);
  const labels = labelsFor(org); const [tab, setTab] = useState("overview"); const [settings, setSettings] = useState(org); const [codes, setCodes] = useState(null); const [cohorts, setCohorts] = useState(null); const [members, setMembers] = useState([]); const [selected, setSelected] = useState(""); const [roster, setRoster] = useState(null); const [assignments, setAssignments] = useState(null); const [feedback, setFeedback] = useState(""); const [error, setError] = useState("");
  const primaryButtonClass = isBrokerageProgram(org) ? "bg-[var(--accent)] text-[var(--surface)]" : "bg-[var(--ink)] text-[var(--surface)]";
  const [cohortForm, setCohortForm] = useState({ name: "", description: "" });
  const id = org.organization_id;
  const loadBase = useCallback(async () => { try { setError(""); const [c, h, m] = await Promise.all([emailAccess ? Promise.resolve({codes: []}) : authFetch(`/api/partner-organizations/${id}/monthly-codes`), authFetch(`/api/partner-organizations/${id}/cohorts`), authFetch(`/api/partner-organizations/${id}/members`)]); setCodes(list(c, "codes")); setCohorts(list(h, "cohorts")); setMembers(list(m, "members")); } catch { setError("Program controls could not be loaded."); } }, [id, emailAccess]);
  const loadCohort = useCallback(async () => { if (!selected) { setRoster(null); setAssignments(null); return; } try { const [r, a] = await Promise.all([authFetch(`/api/partner-organizations/${id}/cohorts/${selected}/roster`), authFetch(`/api/partner-organizations/${id}/assignments`)]); const names = new Map(members.map((person) => [person.user_id, person.name])); setRoster(list(r, "members").map((person) => ({ ...person, name: person.name || names.get(person.user_id) || "Member" }))); setAssignments(list(a, "assignments").filter((x) => x.cohort_id === selected)); } catch { setError("Cohort people could not be loaded."); } }, [id, selected, members]);
  useEffect(() => { if (!selected && cohorts?.length) setSelected(cohorts[0].cohort_id); }, [cohorts, selected]);
  useEffect(() => { loadBase(); }, [loadBase]); useEffect(() => { loadCohort(); }, [loadCohort]);
  const run = async (fn, message) => { try { setError(""); await fn(); setFeedback(message); await loadBase(); await loadCohort(); } catch { setError("That change could not be saved."); } };
  const saveSettings = (e) => { e.preventDefault(); run(() => authFetch(`/api/partner-organizations/${id}`, { method: "PATCH", body: JSON.stringify({ branding_mode: settings.branding_mode, logo_url: settings.logo_url || null, primary_color: settings.primary_color, labels: settings.labels, timezone: settings.timezone, monthly_code_limits: settings.monthly_code_limits }) }), "Organization settings saved."); };
  const createCohort = (e) => { e.preventDefault(); run(() => authFetch(`/api/partner-organizations/${id}/cohorts`, { method: "POST", body: JSON.stringify(cohortForm) }).then(() => setCohortForm({ name: "", description: "" })), "Cohort created."); };
  const editCohort = (cohort) => { const name = window.prompt("Cohort name", cohort.name); if (name?.trim()) run(() => authFetch(`/api/partner-organizations/${id}/cohorts/${cohort.cohort_id}`, { method: "PATCH", body: JSON.stringify({ name: name.trim(), description: cohort.description || null }) }), "Cohort updated."); };
  const archiveCohort = async (cohort) => { if (await deferWithUndo("Cohort archived.")) run(() => authFetch(`/api/partner-organizations/${id}/cohorts/${cohort.cohort_id}`, { method: "DELETE" }), "Cohort archived."); };
  const { mentors, members: rosterMembers } = useMemo(() => assignmentOptions(roster), [roster]);
  const available = members.filter((person) => !rosterPeople(roster).some((r) => r.user_id === person.user_id));
  // 2-click rule: choosing a person adds them right away, using their program role.
  const addRosterPerson = (userId) => { const person = members.find((m) => m.user_id === userId); if (selected && person) run(() => authFetch(`/api/partner-organizations/${id}/cohorts/${selected}/roster`, { method: "POST", body: JSON.stringify({ user_id: userId, role: person.role === "mentor" ? "mentor" : "member" }) }), "Roster updated."); };
  const nameFor = (userId) => (roster || []).find((p) => p.user_id === userId)?.name || members.find((p) => p.user_id === userId)?.name || "Member";
  const assignMentor = (memberId, mentorId) => { const current = (assignments || []).find((a) => a.member_id === memberId); run(async () => { if (current) await authFetch(`/api/partner-organizations/${id}/assignments/${current.assignment_id}`, { method: "DELETE" }); if (mentorId) await authFetch(`/api/partner-organizations/${id}/assignments`, { method: "POST", body: JSON.stringify({ cohort_id: selected, mentor_id: mentorId, member_id: memberId }) }); }, mentorId ? "Assignment saved." : "Assignment removed."); };
  const removeRoster = (person) => run(() => authFetch(`/api/partner-organizations/${id}/cohorts/${selected}/roster/${person.user_id}`, { method: "DELETE" }), "Roster member removed.");
  const copy = async (value) => { await navigator.clipboard.writeText(value); setFeedback("Code copied."); };
  const rotate = async (role) => { if (await deferWithUndo("Rotating this code. The old current-month code will stop working.")) run(() => authFetch(`/api/partner-organizations/${id}/monthly-codes/${role}/rotate`, { method: "POST" }), "Code rotated."); };
  return <div className="contents" style={siteBrandStyle(workspaceBrand)}><Panel><div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{isBrokerageProgram(org) ? "Leadership workspace" : "Admin workspace"}</p><h1 className="mt-2 font-display text-3xl font-semibold">{isBrokerageProgram(org) ? "Help agents make time for meaningful work." : "Steward the room, not the people."}</h1></div><div className="flex flex-wrap rounded-full border border-[var(--border-light)] p-1">{["overview", "codes", "cohorts", "roster"].filter(key => !emailAccess || key !== "codes").map((key) => <button key={key} data-testid={`tab-admin-${key}`} onClick={() => setTab(key)} style={tab === key ? { backgroundColor: workspaceBrand.accentColor, color: "white" } : undefined} className="min-h-11 rounded-full px-3 py-2 text-xs font-semibold">{key[0].toUpperCase() + key.slice(1)}</button>)}</div></div><Notice text={feedback} /><Notice text={error} error /></Panel>
    {emailAccess && <FultonGraceMembers organizationId={id} onChanged={() => { loadBase(); setMemberVersion(value => value + 1); }} />}
    {isBrokerageProgram(org) && <BrokerageExecutionSummary key={memberVersion} org={org} friendlyEmpty={friendlyEmpty} />}
    {tab === "overview" && <Panel className="mt-5"><h2 className="font-display text-xl font-semibold">Organization settings</h2><p className="mt-2 text-sm text-[var(--text-secondary)]">Co-branded leads with “UpSprint for your organization.” White-label leads with your logo and name, with a discreet UpSprint attribution.</p><form onSubmit={saveSettings} className="mt-5 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Branding mode<select data-testid="select-branding-mode" value={settings.branding_mode} onChange={(e) => setSettings({ ...settings, branding_mode: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm"><option value="co_branded">Co-branded</option><option value="white_label">White-label</option></select></label><label className="text-xs font-semibold">Logo URL<input data-testid="input-org-logo-url" value={settings.logo_url || ""} onChange={(e) => setSettings({ ...settings, logo_url: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm" /></label><label className="text-xs font-semibold">Primary color<input data-testid="input-org-primary-color" type="color" value={settings.primary_color || "#bd625f"} onChange={(e) => setSettings({ ...settings, primary_color: e.target.value })} className="mt-1 block h-10 w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-1" /></label><label className="text-xs font-semibold">Timezone<input data-testid="input-org-timezone" value={settings.timezone || "UTC"} onChange={(e) => setSettings({ ...settings, timezone: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm" /></label>{["member", "mentor", "admin", "cohort"].map((role) => <label key={role} className="text-xs font-semibold">{role} label<input data-testid={`input-label-${role}`} value={settings.labels?.[role] || ""} onChange={(e) => setSettings({ ...settings, labels: { ...(settings.labels || {}), [role]: e.target.value } })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm" /></label>)}<Button data-testid="button-save-org-settings" className={`${primaryButtonClass} sm:col-span-2`}><Save size={15} /> Save settings</Button></form></Panel>}
    {tab === "codes" && <Panel className="mt-5"><h2 className="font-display text-xl font-semibold"><LockKeyhole size={18} className="mr-2 inline text-[var(--accent)]" />Monthly access codes</h2><p className="mt-2 text-sm text-[var(--text-secondary)]">Rotating invalidates the old current-month code. Administrator codes are more sensitive.</p><div className="mt-5 grid gap-3">{(codes || []).map((code) => <div key={code.role} className="rounded-xl border border-[var(--border-light)] p-4"><div className="flex flex-wrap justify-between gap-3"><div><b>{code.label}</b><p className="text-xs text-[var(--text-secondary)]">Expires {new Date(code.expires_at).toLocaleDateString()} · {code.remaining_uses} remaining</p></div><code>{code.code}</code></div><div className="mt-3 flex gap-2"><Button onClick={() => copy(code.code)} className="border border-[var(--border-light)]"><Copy size={14} />Copy</Button><Button onClick={() => rotate(code.role)} className="border border-[var(--border-light)]"><RefreshCw size={14} />Early rotate</Button></div></div>)}</div></Panel>}
    {tab === "cohorts" && <Panel className="mt-5"><h2 className="font-display text-xl font-semibold">{labels.cohort}s</h2><form onSubmit={createCohort} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1.5fr_auto]"><input value={cohortForm.name} required placeholder="Name" onChange={(e) => setCohortForm({ ...cohortForm, name: e.target.value })} className="rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm" /><input value={cohortForm.description} placeholder="Description" onChange={(e) => setCohortForm({ ...cohortForm, description: e.target.value })} className="rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm" /><Button className={primaryButtonClass}>Create</Button></form><div className="mt-5 space-y-2">{(cohorts || []).map((cohort) => <div key={cohort.cohort_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--section-tint)] p-4"><span><b>{cohort.name}</b><small className="ml-2 text-[var(--text-secondary)]">{cohort.description}</small></span><span className="flex gap-2"><Button onClick={() => { setSelected(cohort.cohort_id); setTab("roster"); }} className="border border-[var(--border-light)]">Open</Button><Button onClick={() => editCohort(cohort)} className="border border-[var(--border-light)]">Edit</Button><Button onClick={() => archiveCohort(cohort)} className="border border-[var(--border-light)] text-[var(--status-error)]"><Trash2 size={14} />Archive</Button></span></div>)}</div></Panel>}
    {tab === "roster" && <Panel className="mt-5"><label className="text-xs font-semibold">Selected {labels.cohort}<select value={selected} onChange={(e) => setSelected(e.target.value)} className="mt-1 block rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm"><option value="">Choose a {labels.cohort.toLowerCase()}</option>{(cohorts || []).map((c) => <option key={c.cohort_id} value={c.cohort_id}>{c.name}</option>)}</select></label>{selected && <div className="mt-6 grid gap-8 lg:grid-cols-2"><div><h3 className="font-display text-lg font-semibold">Roster</h3><label className="mt-3 block text-xs font-semibold">Add a person<select data-testid="select-roster-add" value="" onChange={(e) => addRosterPerson(e.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm"><option value="">Choose who joins this {labels.cohort.toLowerCase()}</option>{available.map((m) => <option key={m.user_id} value={m.user_id}>{m.name} · {m.role === "mentor" ? labels.mentor : labels.member}</option>)}</select></label><div className="mt-4 space-y-2">{(roster || []).map((p) => <div key={p.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--section-tint)] p-3 text-sm"><span>{p.name || "Member"} · {p.role === "mentor" ? labels.mentor : labels.member}</span><span className="flex flex-wrap items-center gap-3">{p.role !== "mentor" && mentors.length > 0 && <select aria-label={`${labels.mentor} for ${p.name || "Member"}`} data-testid={`select-member-mentor-${p.user_id}`} value={(assignments || []).find((a) => a.member_id === p.user_id)?.mentor_id || ""} onChange={(e) => assignMentor(p.user_id, e.target.value)} className="rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] p-2 text-xs"><option value="">No {labels.mentor.toLowerCase()}</option>{mentors.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}</select>}<button onClick={() => removeRoster(p)} className="text-xs text-[var(--status-error)]">Remove</button></span></div>)}</div></div><div><h3 className="font-display text-lg font-semibold">{labels.mentor} assignments</h3><p className="mt-1 text-xs text-[var(--text-secondary)]">Pick a {labels.mentor.toLowerCase()} next to each person in the roster.</p><div className="mt-4 space-y-2">{(assignments || []).map((a) => <div key={a.assignment_id} className="flex justify-between rounded-lg bg-[var(--section-tint)] p-3 text-sm">{nameFor(a.mentor_id)} → {nameFor(a.member_id)}<button onClick={() => run(() => authFetch(`/api/partner-organizations/${id}/assignments/${a.assignment_id}`, { method: "DELETE" }), "Assignment removed.")} className="text-xs text-[var(--status-error)]">Remove</button></div>)}</div></div></div>}</Panel>}
  </div>;
}