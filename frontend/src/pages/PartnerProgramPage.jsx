import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Copy, HeartHandshake, LifeBuoy, LockKeyhole, RefreshCw } from "lucide-react";
import { authFetch } from "@/lib/queryClient";
import { isBrokerageProgram, labelsFor, list, mentorMembers, readPartnerRole, rememberPartnerRole, roleExplanationKey } from "./partnerProgramUtils";
import PartnerAdminWorkspace, { BrokerageExecutionSummary } from "./PartnerAdminWorkspace";
import PartnerRoleChoice from "./PartnerRoleChoice";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import FultonGraceRooms, { FultonGraceJoinButton } from "@/components/FultonGraceRooms";
import { PoweredByUpSprint } from "@/components/PartnerAttribution";
import { deferWithUndo } from '@/lib/undoableAction';
import PublicEntryTemplate from "@/components/shared/PublicEntryTemplate";
import FultonGracePublicHomepage from "@/components/FultonGracePublicHomepage";
import { SITE_BRANDS, brandForOrganization, siteBrandStyle } from "@/lib/siteBrand";
import FultonGraceEmailEntry from "@/components/FultonGraceEmailEntry";
import { FultonGraceHeroRoom, LeadershipTeaser, STEP_VISUALS } from "@/components/FultonGracePublicVisuals";
import { useSiteBrand } from "@/context/SiteBrandContext";
import SiteBrandIdentity from "@/components/shared/SiteBrandIdentity";
import SharedSignInProgress from "@/components/shared/SharedSignInProgress";
import { PublicEntryFrame, InlineError, Stage1Button } from "@/components/shared/Stage1Components";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const cleanColor = (value) => /^#[0-9a-f]{6}$/i.test(value || "") ? value : "#bd625f";

function Notice({ message, error }) { return message ? <p role={error ? "alert" : "status"} className={`mt-3 text-sm ${error ? "text-[var(--status-error)]" : "text-[var(--accent)]"}`}>{message}</p> : null; }
function Button({ children, className = "", ...props }) { return <button {...props} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-wait disabled:opacity-50 ${className}`}>{children}</button>; }
function Panel({ children, className = "" }) { return <section className={`rounded-[1.35rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7 ${className}`}>{children}</section>; }
function Loading() { return <div className="space-y-4"><div className="h-48 rounded-2xl bg-[var(--section-tint)]" /><div className="h-32 rounded-2xl bg-[var(--section-tint)]" /></div>; }

function Brand({ org, labels }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandForOrganization(org, inheritedBrand);
  const brokerage = isBrokerageProgram(org);
  return <header className="mb-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div className="flex min-w-0 items-center gap-3"><SiteBrandIdentity brandOverride={brand} /><p className="text-xs text-[var(--text-secondary)]">{brokerage ? "Agent workspace" : org.branding_mode === "co_branded" ? "UpSprint partner program" : "Private partner space"}</p></div>
     <PoweredByUpSprint className="shrink-0 basis-full text-[10px] sm:basis-auto" />
  </header>;
}

function PublicView({ org, goAuth, user }) {
  const emailAccess = org.slug === "fulton-grace";
  const labels = labelsFor(org);
  const brokerage = isBrokerageProgram(org);
  const [role, setRole] = useState(readPartnerRole);
  const officeHours = String(org.office_hours_label || "").trim();
  const officeHoursText = officeHours
    ? (/^office hours:/i.test(officeHours) ? officeHours : `Office hours: ${officeHours}`)
    : "Office hours: Mondays and Wednesdays, 8:30–9:30 AM Central";
  const heroText = <><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{org.slug === "fulton-grace" ? "Fulton Grace Focus" : brokerage ? "Fulton Grace agent program" : "A supportive place to begin"}</p><h1 className="mt-4 max-w-2xl font-display text-4xl font-semibold leading-tight tracking-[-.05em] sm:text-6xl">{brokerage ? "Make room for the work that grows your business." : "Choose the work. Ask for help. Keep moving."}</h1><p className="mt-5 max-w-xl text-base leading-7 text-[var(--text-secondary)]">{brokerage ? "Fulton Grace agents choose a clear Commitment, focus in a Sprint, and work alongside other Fulton Grace agents in a live Room." : `${org.name} gives ${labels.member.toLowerCase()}s a private place to focus, make Commitments, and reach a trusted ${labels.mentor.toLowerCase()} when the next step is unclear.`}</p>{brokerage && <p className="mt-5 text-sm font-medium text-[var(--text-secondary)]" data-testid="fulton-grace-office-hours">{officeHoursText}</p>}</>;
  const steps = brokerage ? [["01", "Choose a Commitment", "Call back 5 expired listings"], ["02", "Focus in a Sprint", "Focus for up to 75 minutes, then take 15 minutes to recover."], ["03", "Work alongside other agents", "Join a live Room with Fulton Grace colleagues."]] : [["01", "Choose a Commitment", "Name the next useful piece of work."], ["02", "Focus in your own way", "A calm workspace, without public scores."], ["03", "Ask when you need a hand", `Your ${labels.mentor.toLowerCase()} sees only what helps them support you.`]];
  const signIn = <>
        {emailAccess ? <p className="text-sm text-[var(--text-secondary)]">Sign in with your @fultongrace.com email. Your verified work email gives you Agent access automatically.</p> : <PartnerRoleChoice value={role} onChange={setRole} org={org} />}
        <Button data-testid="button-sign-in-program" disabled={!emailAccess && !role} onClick={() => { if (!emailAccess) rememberPartnerRole(role); goAuth(); }} className={`w-full ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} text-[var(--surface)]`}>{user ? (emailAccess ? "Continue" : "Join your program") : "Sign in to continue"} <ArrowRight size={16} /></Button>
        {brokerage && !emailAccess && <Link to="/join?program=fulton-grace" data-testid="link-join-fulton-grace" className="block pt-1 text-center text-sm font-medium text-[var(--accent)] underline underline-offset-4">Have an access code? Join Fulton Grace</Link>}
  </>;
  // Signed-out brokerage visitors get the same copy with product previews.
  if (brokerage && !user) return <div className="space-y-5" data-testid="fulton-grace-public-visual">
    <div className="grid gap-5 lg:grid-cols-[1.05fr_.95fr]">
      <Panel className="relative overflow-hidden">
        <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[var(--accent-dim)] blur-3xl" />
        <div className="relative">{heroText}<div className="mt-7 max-w-md space-y-4">{signIn}</div></div>
      </Panel>
      <Panel className="flex items-center !p-3 sm:!p-5"><FultonGraceHeroRoom /></Panel>
    </div>
    <Panel><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">How it works</p>
      <ol className="mt-6 grid gap-7 md:grid-cols-3">{steps.map(([n, title, copy], index) => { const Visual = STEP_VISUALS[index]; return <li key={n} className="flex flex-col gap-4"><div className="flex gap-4"><span className="font-mono text-xs text-[var(--accent)]">{n}</span><div><h2 className="font-display text-lg font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">{copy}</p></div></div>{Visual && <Visual />}</li>; })}</ol>
    </Panel>
    <section aria-label="Leadership preview" className="mx-auto w-full max-w-xl"><LeadershipTeaser /></section>
  </div>;
  return <div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
      <Panel className="relative overflow-hidden">
      <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[var(--accent-dim)] blur-3xl" />
      <div className="relative"><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{org.slug === "fulton-grace" ? "Fulton Grace Focus" : brokerage ? "Fulton Grace agent program" : "A supportive place to begin"}</p><h1 className="mt-4 max-w-2xl font-display text-4xl font-semibold leading-tight tracking-[-.05em] sm:text-6xl">{brokerage ? "Make room for the work that grows your business." : "Choose the work. Ask for help. Keep moving."}</h1><p className="mt-5 max-w-xl text-base leading-7 text-[var(--text-secondary)]">{brokerage ? "Fulton Grace agents choose a clear Commitment, focus in a Sprint, and work alongside other Fulton Grace agents in a live Room." : `${org.name} gives ${labels.member.toLowerCase()}s a private place to focus, make Commitments, and reach a trusted ${labels.mentor.toLowerCase()} when the next step is unclear.`}</p>{brokerage && <p className="mt-5 text-sm font-medium text-[var(--text-secondary)]" data-testid="fulton-grace-office-hours">{officeHoursText}</p>}</div>
    </Panel>
      <Panel><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">How it works</p><div className="mt-6 space-y-6">{(brokerage ? [["01", "Choose a Commitment", "Call back 5 expired listings"], ["02", "Focus in a Sprint", "Focus for up to 75 minutes, then take 15 minutes to recover."], ["03", "Work alongside other agents", "Join a live Room with Fulton Grace colleagues."]] : [["01", "Choose a Commitment", "Name the next useful piece of work."], ["02", "Focus in your own way", "A calm workspace, without public scores."], ["03", "Ask when you need a hand", `Your ${labels.mentor.toLowerCase()} sees only what helps them support you.`]]).map(([n, title, copy]) => <div key={n} className="flex gap-4"><span className="font-mono text-xs text-[var(--accent)]">{n}</span><div><h2 className="font-display text-lg font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">{copy}</p></div></div>)}
        {emailAccess ? <p className="text-sm text-[var(--text-secondary)]">Sign in with your @fultongrace.com email. Your verified work email gives you Agent access automatically.</p> : <PartnerRoleChoice value={role} onChange={setRole} org={org} />}
        <Button data-testid="button-sign-in-program" disabled={!emailAccess && !role} onClick={() => { if (!emailAccess) rememberPartnerRole(role); goAuth(); }} className={`w-full ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} text-[var(--surface)]`}>{user ? (emailAccess ? "Continue" : "Join your program") : "Sign in to continue"} <ArrowRight size={16} /></Button>
        {brokerage && !emailAccess && <Link to="/join?program=fulton-grace" data-testid="link-join-fulton-grace" className="block pt-1 text-center text-sm font-medium text-[var(--accent)] underline underline-offset-4">Have an access code? Join Fulton Grace</Link>}
      </div></Panel>
  </div>;
}

const explanations = {
  member: {
    eyebrow: "Your member workspace",
    title: "You choose the next useful step.",
    steps: [
      ["Make a Commitment", "Name the concrete action that will move your work forward."],
      ["Focus in a Sprint", "Give that Commitment protected attention without a public score."],
      ["Ask for help", "Reach your mentor when the next step is unclear."],
    ],
    note: "Your organization code confirms what you can access.",
  },
  mentor: {
    eyebrow: "Your mentor workspace",
    title: "Support the person, not a number.",
    steps: [
      ["See assigned members", "Your workspace shows only the people assigned to you."],
      ["Understand progress", "Review Commitments and Sprints as context, not as a score."],
      ["Offer a next step", "Respond to help requests with clear, useful support."],
    ],
    note: "Your confirmed program membership decides what you can access.",
  },
  admin: {
    eyebrow: "Your administrator workspace",
    title: "Care for the program around the work.",
    steps: [
      ["Manage access", "Share the right monthly code with each type of participant."],
      ["Organize the program", "Set up cohorts, rosters, and mentor assignments."],
      ["Protect private work", "Support the program without turning progress into surveillance."],
    ],
    note: "Your confirmed administrator membership decides what you can access.",
  },
};

function RoleExplanation({ user, org, membership, onDismiss }) {
  const role = membership?.role;
  const brokerageExplanations = {
    member: { eyebrow: "Your agent workspace", title: "Protect time for the work that grows your business.", steps: [["Choose a Commitment", "Name the next practical step for your business."], ["Focus in a Sprint", "Set aside focused time, then take a recovery break."], ["Work alongside your team", "Join a live Room with other Fulton Grace agents."]], note: "Your organization access is confirmed by your membership." },
    mentor: { eyebrow: "Your team lead workspace", title: "Help agents keep good work moving.", steps: [["See your assigned agents", "Review their daily Commitments."], ["Follow through", "Use weekly activity as context for useful support."], ["Make time to connect", "Meet agents in a live Room."]], note: "Your team lead access is confirmed by your membership." },
    admin: { eyebrow: "Your leadership workspace", title: "Make it easier for agents to do their best work.", steps: [["Review daily Commitments", "See the work agents chose to move forward."], ["Follow the week", "Review completed work for each agent."], ["Stay connected", "Use live Rooms and office hours to support the team."]], note: "Your leadership access is confirmed by your membership." },
  };
  const copy = isBrokerageProgram(org) ? brokerageExplanations[role] : explanations[role];
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!copy) return;
    const key = roleExplanationKey(user?.user_id || user?.id || "current", org?.organization_id, role);
    try { if (localStorage.getItem(key) !== "dismissed") setVisible(true); } catch (_) { setVisible(true); }
  }, [copy, org?.organization_id, role, user]);
  if (!visible || !copy) return null;
  const dismiss = () => {
    const key = roleExplanationKey(user?.user_id || user?.id || "current", org?.organization_id, role);
    try { localStorage.setItem(key, "dismissed"); } catch (_) {}
    setVisible(false);
    onDismiss?.();
  };
  return <section aria-labelledby="partner-role-explanation-title" data-testid="partner-role-explanation" className="mb-5"><div className="relative w-full rounded-[1.35rem] border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-8"><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{copy.eyebrow}</p><h2 id="partner-role-explanation-title" className="mt-3 font-display text-3xl font-semibold tracking-[-.04em]">{copy.title}</h2><ol className="mt-6 space-y-4">{copy.steps.map(([title, description], index) => <li key={title} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-dim)] font-mono text-xs font-semibold text-[var(--accent)]">{index + 1}</span><span><b className="block text-sm">{title}</b><span className="mt-1 block text-sm leading-6 text-[var(--text-secondary)]">{description}</span></span></li>)}</ol><p className="mt-6 rounded-xl bg-[var(--section-tint)] p-3 text-xs leading-5 text-[var(--text-secondary)]">{copy.note}</p><button data-testid="button-dismiss-role-explanation" onClick={dismiss} className="mt-6 rounded-full border border-[var(--border-light)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)]">Got it, hide this</button></div></section>;
}

export function HelpRequests({ orgId, role, labels, org }) {
  const [requests, setRequests] = useState(null); const [message, setMessage] = useState(""); const [feedback, setFeedback] = useState(""); const [error, setError] = useState("");
  const brokerage = isBrokerageProgram(org);
  const load = useCallback(async () => { try { setError(""); setRequests(await authFetch(`/api/partner-organizations/${orgId}/help-requests?status=all`)); } catch { setError("Help requests are not available right now."); } }, [orgId]);
  useEffect(() => { load(); }, [load]);
  const rows = list(requests, "requests");
  const create = async (e) => { e.preventDefault(); if (!message.trim()) return; try { await authFetch(`/api/partner-organizations/${orgId}/help-requests`, { method: "POST", body: JSON.stringify({ message: message.trim() }) }); setMessage(""); setFeedback("Your request is with your mentor."); load(); } catch { setError("We could not send that request."); } };
  const update = async (id, status, response) => { try { await authFetch(`/api/partner-organizations/${orgId}/help-requests/${id}`, { method: "PATCH", body: JSON.stringify({ status, ...(response ? { response } : {}) }) }); setFeedback(status === "closed" ? "Request closed." : "Response saved."); load(); } catch { setError("That request could not be updated."); } };
  return <Panel className="mt-5"><div className="flex items-start gap-3"><LifeBuoy className="mt-1 text-[var(--accent)]" size={20} /><div><h2 className="font-display text-2xl font-semibold">Help requests</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Ask plainly. A {labels.mentor.toLowerCase()} will meet you where you are.</p></div></div>{role === "member" && <form onSubmit={create} className="mt-6"><label htmlFor="partner-help-message" className="text-sm font-semibold">What would be useful right now?</label><textarea id="partner-help-message" data-testid="input-help-message" rows="3" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="I am stuck on..." className="mt-2 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] p-3 text-sm outline-none focus:border-[var(--accent)]" /><Button data-testid="button-send-help" disabled={!message.trim()} className={`mt-3 ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} text-[var(--surface)]`}>Ask for help</Button></form>}<Notice message={feedback} /><Notice message={error} error />{requests === null && !error ? <div className="mt-6 h-24 rounded-xl bg-[var(--section-tint)]" /> : rows.length === 0 ? <p className="mt-6 rounded-xl border border-dashed border-[var(--border-light)] p-7 text-center text-sm text-[var(--text-secondary)]">Nothing needs your attention here.</p> : <div className="mt-6 space-y-3">{rows.map((item) => <RequestRow key={item.request_id} item={item} canRespond={role !== "member"} onUpdate={update} brokerage={brokerage} />)}</div>}</Panel>;
}
function RequestRow({ item, canRespond, onUpdate, brokerage }) { const [response, setResponse] = useState(""); return <article className="rounded-xl border border-[var(--border-light)] p-4"><div className="flex flex-wrap justify-between gap-2"><span className="rounded-full bg-[var(--accent-dim)] px-3 py-1 text-xs font-semibold">{String(item.status || "open").replace("_", " ")}</span><time className="text-xs text-[var(--text-light)]">{item.created_at ? new Date(item.created_at).toLocaleDateString() : ""}</time></div><p className="mt-3 text-sm leading-6">{item.message}</p>{item.mentor_response && <p className="mt-3 border-l-2 border-[var(--accent)] pl-3 text-sm text-[var(--text-secondary)]">{item.mentor_response}</p>}{canRespond && item.status !== "closed" && <div className="mt-4 flex flex-col gap-2 sm:flex-row"><input aria-label="Mentor response" value={response} onChange={(e) => setResponse(e.target.value)} placeholder="Write a useful next step" className="min-w-0 flex-1 rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2 text-sm" /><Button data-testid={`button-respond-${item.request_id}`} onClick={() => onUpdate(item.request_id, "in_progress", response)} className={`${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} text-[var(--surface)]`}>Save response</Button><Button data-testid={`button-close-request-${item.request_id}`} onClick={() => onUpdate(item.request_id, "closed")} className="border border-[var(--border-light)] text-[var(--ink)]">Close</Button></div>}</article>; }

function MemberHome({ org, membership }) { const labels = labelsFor(org); const brokerage = isBrokerageProgram(org); return <><Panel><div className="flex items-start gap-4"><div className="rounded-xl bg-[var(--accent-dim)] p-3 text-[var(--accent)]"><HeartHandshake size={24} /></div><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{org.slug === "fulton-grace" ? "Fulton Grace Focus" : brokerage ? "Fulton Grace agent workspace" : "Your private workspace"}</p><h1 className="mt-2 font-display text-3xl font-semibold tracking-[-.04em]">What would make today feel useful?</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">{brokerage ? "Choose a Commitment, focus in a Sprint, and ask your team lead for a useful next step." : `Choose a Commitment, focus at your pace, and ask your ${labels.mentor.toLowerCase()} for a hand when you need one.`}</p></div></div><div className="mt-7 grid gap-3 sm:grid-cols-3">{(brokerage ? [["Choose", "one clear Commitment"], ["Focus", "in a focused Sprint"], ["Ask", "your team lead when you need a hand"]] : [["Choose", "one clear Commitment"], ["Focus", "without a scoreboard"], ["Ask", "when the next step is unclear"]]).map(([a, b]) => <div key={a} className="rounded-xl bg-[var(--section-tint)] p-4"><p className="font-display text-lg font-semibold">{a}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{b}</p></div>)}</div></Panel><HelpRequests orgId={org.organization_id} role={membership.role} labels={labels} org={org} /></>; }

function MentorHome({ org }) { const [data, setData] = useState(null); const [error, setError] = useState(""); const load = useCallback(() => authFetch(`/api/partner-organizations/${org.organization_id}/mentor/home`).then(setData).catch(() => setError("Mentor workspace could not be loaded.")), [org.organization_id]); useEffect(() => { load(); }, [load]); if (error) return <Panel><Notice message={error} error /><Button onClick={load} className="mt-4 bg-[var(--ink)] text-[var(--surface)]">Try again</Button></Panel>; if (!data) return <Loading />; const students = list(data, "students"); return <><Panel><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">Mentor workspace</p><h1 className="mt-2 font-display text-4xl font-semibold tracking-[-.05em]">Open the notebook. Meet the person.</h1><p className="mt-3 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">A short list of assigned {labelsFor(org).member.toLowerCase()}s and useful next steps. No one is being scored here.</p></Panel><Panel className="mt-5"><h2 className="font-display text-xl font-semibold">Assigned {labelsFor(org).member}s</h2>{students.length ? <div className="mt-5 grid gap-3 sm:grid-cols-2">{students.map((s) => <div key={s.user_id} className="rounded-xl border border-[var(--border-light)] p-4"><p className="font-semibold">{s.name || "Member"}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{Number(s.open_help_requests || 0)} open help requests</p></div>)}</div> : <p className="mt-5 rounded-xl border border-dashed border-[var(--border-light)] p-7 text-center text-sm text-[var(--text-secondary)]">No assigned {labelsFor(org).member.toLowerCase()}s yet.</p>}</Panel><HelpRequests orgId={org.organization_id} role="mentor" labels={labelsFor(org)} /></>; }

function MentorProgress({ org, member, onClose }) {
  const [data, setData] = useState(null); const [error, setError] = useState("");
  useEffect(() => { authFetch(`/api/partner-organizations/${org.organization_id}/members/${member.user_id}/progress`).then(setData).catch(() => setError("Progress could not be loaded.")); }, [org.organization_id, member.user_id]);
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={`${member.name || "Member"}'s progress`}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[var(--surface)] p-6"
      dismissOnOutside={false}
    >
      <div className="flex justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">Mentor notebook</p>
          <h2 className="mt-2 font-display text-2xl font-semibold">{member.name || "Member"}'s progress</h2>
        </div>
        <button onClick={onClose} aria-label="Close progress">Close</button>
      </div>
      {!data && !error && <Loading />}
      {error && <Notice message={error} error />}
      {data && <div className="mt-6 space-y-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(data.totals || {}).map(([key, value]) => <div key={key} className="rounded-xl bg-[var(--section-tint)] p-3"><b className="font-display text-xl">{value}</b><p className="mt-1 text-xs text-[var(--text-secondary)]">{key.replaceAll("_", " ")}</p></div>)}
        </div>
        <section><h3 className="font-semibold">Recent Commitments</h3><div className="mt-2 space-y-2">{(data.commitments || []).slice(0, 8).map((item, index) => <div key={`${item.title}-${index}`} className="rounded-lg border border-[var(--border-light)] p-3 text-sm">{item.title || "Untitled Commitment"} <span className="text-[var(--text-secondary)]">· {item.completed ? "Completed" : "In progress"}</span></div>)}</div></section>
        <section><h3 className="font-semibold">Completed Sprints</h3><div className="mt-2 space-y-2">{(data.completed_sprints || []).slice(0, 6).map((sprint, index) => <div key={`${sprint.completed_at}-${index}`} className="rounded-lg bg-[var(--section-tint)] p-3 text-sm">{Number(sprint.duration_minutes || 0)} minutes focused</div>)}</div><p className="mt-3 text-sm text-[var(--text-secondary)]">Open help requests: {Array.isArray(data.open_help_requests) ? data.open_help_requests.length : Number(data.open_help_requests || 0)}</p></section>
      </div>}
    </AccessibleDialog>
  );
}

export function ContractMentorHome({ org, friendlyEmpty = false }) { const [data, setData] = useState(null); const [error, setError] = useState(""); const [member, setMember] = useState(null); const brokerage = isBrokerageProgram(org); const load = useCallback(() => authFetch(`/api/partner-organizations/${org.organization_id}/mentor/home`).then(setData).catch(() => setError("Mentor workspace could not be loaded.")), [org.organization_id]); useEffect(() => { load(); }, [load]); if (error) return <Panel><Notice message={error} error /><Button onClick={load} className={`mt-4 ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} text-[var(--surface)]`}>Try again</Button></Panel>; if (!data) return <Loading />; const people = mentorMembers(data); return <><Panel><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">{brokerage ? "Team lead workspace" : "Mentor workspace"}</p><h1 className="mt-2 font-display text-4xl font-semibold">{brokerage ? "Help agents keep good work moving." : "Open the notebook. Meet the person."}</h1><p className="mt-3 text-sm text-[var(--text-secondary)]">{brokerage ? "Review daily Commitments and follow up with agents on useful next steps." : "Only assigned members and descriptive progress are shown here. No scores or rankings."}</p></Panel>{brokerage && <BrokerageExecutionSummary org={org} friendlyEmpty={friendlyEmpty} />}<Panel className="mt-5"><h2 className="font-display text-xl font-semibold">{brokerage ? "Your assigned agents" : `Assigned ${labelsFor(org).member}s`}</h2>{people.length ? <div className="mt-5 grid gap-3 sm:grid-cols-2">{people.map((person) => brokerage ? <div key={person.user_id} className="rounded-xl border border-[var(--border-light)] p-4"><p className="font-semibold">{person.name || "Agent"}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Assigned to you</p></div> : <button key={person.user_id} onClick={() => setMember(person)} className="rounded-xl border border-[var(--border-light)] p-4 text-left hover:bg-[var(--section-tint)]"><p className="font-semibold">{person.name || "Member"}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Open progress report</p></button>)}</div> : <p className="mt-5 rounded-xl border border-dashed border-[var(--border-light)] p-7 text-center text-sm text-[var(--text-secondary)]">{brokerage ? "No assigned agents yet." : "No assigned members yet."}</p>}</Panel><HelpRequests orgId={org.organization_id} role="mentor" labels={labelsFor(org)} org={org} />{member && !brokerage && <MentorProgress org={org} member={member} onClose={() => setMember(null)} />}</>; }

function AdminHome({ org }) {
  const [tab, setTab] = useState("overview"); const [codes, setCodes] = useState(null); const [cohorts, setCohorts] = useState(null); const [name, setName] = useState(""); const [feedback, setFeedback] = useState(""); const [error, setError] = useState("");
  const load = useCallback(async () => { try { setError(""); const [c, h] = await Promise.all([authFetch(`/api/partner-organizations/${org.organization_id}/monthly-codes`), authFetch(`/api/partner-organizations/${org.organization_id}/cohorts`)]); setCodes(list(c, "codes")); setCohorts(list(h, "cohorts")); } catch { setError("Program controls could not be loaded."); } }, [org.organization_id]); useEffect(() => { load(); }, [load]);
  const rotate = async (role) => { if (!(await deferWithUndo("Rotating this code. The old current-month code will stop working."))) return; try { await authFetch(`/api/partner-organizations/${org.organization_id}/monthly-codes/${role}/rotate`, { method: "POST" }); setFeedback("New code ready. The old current-month code is invalid."); load(); } catch { setError("Code could not be rotated."); } };
  const createCohort = async (e) => { e.preventDefault(); if (!name.trim()) return; try { await authFetch(`/api/partner-organizations/${org.organization_id}/cohorts`, { method: "POST", body: JSON.stringify({ name: name.trim() }) }); setName(""); setFeedback("Cohort created."); load(); } catch { setError("Cohort could not be created."); } };
  const copy = async (code) => { try { await navigator.clipboard.writeText(code); setFeedback("Code copied."); } catch { setError("Copy is not available here."); } };
  return <><Panel><div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">Admin workspace</p><h1 className="mt-2 font-display text-3xl font-semibold">Steward the room, not the people.</h1><p className="mt-2 text-sm text-[var(--text-secondary)]">Branding, access, cohorts, and support in one calm place.</p></div><div className="flex rounded-full border border-[var(--border-light)] p-1">{["overview", "codes", "cohorts"].map((key) => <button data-testid={`tab-admin-${key}`} key={key} onClick={() => setTab(key)} className={`rounded-full px-3 py-2 text-xs font-semibold ${tab === key ? "bg-[var(--ink)] text-[var(--surface)]" : "text-[var(--text-secondary)]"}`}>{key[0].toUpperCase() + key.slice(1)}</button>)}</div></div><Notice message={feedback} /><Notice message={error} error /></Panel>{tab === "overview" && <Panel className="mt-5"><h2 className="font-display text-xl font-semibold">Program settings</h2><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Members see {labelsFor(org).member.toLowerCase()}s, {labelsFor(org).mentor.toLowerCase()}s, and {labelsFor(org).cohort.toLowerCase()}s throughout the program. Their private work stays private.</p></Panel>}{tab === "codes" && <Panel className="mt-5"><div className="flex items-center gap-2"><LockKeyhole size={18} className="text-[var(--accent)]" /><h2 className="font-display text-xl font-semibold">Monthly access codes</h2></div><p className="mt-2 text-sm text-[var(--text-secondary)]">Codes expire at the end of the current month. Rotating invalidates the old code immediately.</p>{codes === null ? <Loading /> : <div className="mt-5 grid gap-3">{codes.map((code) => <div key={code.role} className={`rounded-xl border p-4 ${code.role === "admin" ? "border-[var(--status-warning)] bg-[var(--status-warning)]/10" : "border-[var(--border-light)]"}`}><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">{code.label}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Expires {new Date(code.expires_at).toLocaleDateString()} · {code.remaining_uses} remaining</p></div><code className="rounded-lg bg-[var(--section-tint)] px-3 py-2 text-xs">{code.code}</code></div><div className="mt-3 flex gap-2"><Button onClick={() => copy(code.code)} className="border border-[var(--border-light)] text-[var(--ink)]"><Copy size={14} /> Copy</Button><Button onClick={() => rotate(code.role)} className="border border-[var(--border-light)] text-[var(--ink)]"><RefreshCw size={14} /> Early rotate</Button></div></div>)}</div>}</Panel>}{tab === "cohorts" && <Panel className="mt-5"><h2 className="font-display text-xl font-semibold">{labelsFor(org).cohort}s</h2><form onSubmit={createCohort} className="mt-4 flex flex-col gap-2 sm:flex-row"><input data-testid="input-partner-cohort-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`New ${labelsFor(org).cohort.toLowerCase()} name`} className="flex-1 rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-4 py-3 text-sm" /><Button data-testid="button-create-partner-cohort" className="bg-[var(--ink)] text-[var(--surface)]">Create {labelsFor(org).cohort.toLowerCase()}</Button></form>{cohorts === null ? <Loading /> : cohorts.length ? <div className="mt-5 space-y-2">{cohorts.map((cohort) => <div key={cohort.cohort_id} className="rounded-xl bg-[var(--section-tint)] p-4"><p className="font-semibold">{cohort.name}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{cohort.description || "No description yet."}</p></div>)}</div> : <p className="mt-5 rounded-xl border border-dashed border-[var(--border-light)] p-7 text-center text-sm text-[var(--text-secondary)]">Create the first {labelsFor(org).cohort.toLowerCase()}.</p>}</Panel>}{tab !== "codes" && <HelpRequests orgId={org.organization_id} role="admin" labels={labelsFor(org)} />}</>;
}

export default function PartnerProgramPage({ user, onUserRefresh, onLogout, slug: fixedSlug, dedicatedHost = false, publicOnly = false }) {
  const params = useParams(); const slug = fixedSlug || params.slug || "fulton-grace"; const navigate = useNavigate(); const [org, setOrg] = useState(null); const [membership, setMembership] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const inheritedBrand = useSiteBrand();
  const statusBrand = slug === "fulton-grace" ? SITE_BRANDS.fultongrace : inheritedBrand;
  const isDedicatedFultonGraceHost = dedicatedHost || isFultonGraceHost();
  const load = useCallback(async () => { try { setLoading(true); setError(""); const safe = await fetch(`${process.env.REACT_APP_BACKEND_URL || ""}/api/partner-organizations/slug/${slug}`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }); setOrg(safe); if (user && !publicOnly) { const mine = await authFetch("/api/partner-organizations/mine"); const found = list(mine, "organizations").find((x) => x.organization?.organization_id === safe.organization_id); setMembership(found?.membership || null); } } catch { setError("This partner program could not be found."); } finally { setLoading(false); } }, [slug, user, publicOnly]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (org?.slug !== "fulton-grace" || !user || publicOnly) return undefined;
    let active = true;
    let sequence = 0;
    const refresh = async () => {
      const request = ++sequence;
      try {
        const mine = await authFetch("/api/partner-organizations/mine");
        const found = list(mine, "organizations").find(entry => entry.organization?.organization_id === org.organization_id);
        if (active && request === sequence) setMembership(found?.membership || null);
      } catch { /* Privileged APIs recheck access even if this refresh fails. */ }
    };
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("fulton-grace-membership-changed", refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("focus", refresh); window.removeEventListener("fulton-grace-membership-changed", refresh); };
  }, [org?.organization_id, org?.slug, user, publicOnly]);
  if (loading) return <SharedSignInProgress brandOverride={statusBrand} message="Loading program…" />;
  if (error || !org) return <PublicEntryFrame brandOverride={statusBrand} title="This partner program is unavailable." description="Try again in a moment." className="flex items-center">
    <InlineError>{error || "This partner program could not be found."}</InlineError>
    <Stage1Button type="button" variant="primary" onClick={load} className="mt-5">Try again</Stage1Button>
  </PublicEntryFrame>;
  const primaryColor = cleanColor(org.primary_color);
  const brokerage = isBrokerageProgram(org);
  const goAuth = () => user
    ? navigate(`/join?program=${encodeURIComponent(slug)}`)
    : navigate(`/auth?mode=login&redirect=${encodeURIComponent(isDedicatedFultonGraceHost ? "/" : slug === "fulton-grace" ? "/join?program=fulton-grace" : fixedSlug ? "/fulton-grace" : `/program/${slug}`)}`);
  if (org.slug === "fulton-grace" && user && !publicOnly) {
    if (!membership) return <FultonGraceEmailEntry user={user} onLogout={onLogout} />;
    if (fixedSlug === "fulton-grace") return <Navigate to={isDedicatedFultonGraceHost ? "/" : "/app"} replace />;
  }
  if (org.slug === "fulton-grace" && brokerage && !user) return <FultonGracePublicHomepage org={org} onSignIn={goAuth} />;
  if (org.slug === "fulton-grace" && brokerage && (!user || !membership)) return <PublicEntryTemplate
    contentKey={org.slug === "fulton-grace" ? "fultongrace" : "upsprint"}
    brandOverride={org.slug === "fulton-grace" ? SITE_BRANDS.fultongrace : undefined}
    destination={undefined}
    signInDestination={undefined}
    onAction={goAuth}
    actionLabel={user ? "Continue" : undefined}
    pageTestId="fulton-grace-public-entry"
  />;
  const vars = org.slug === "fulton-grace"
    ? siteBrandStyle(brandForOrganization(org, SITE_BRANDS.fultongrace))
    : { "--accent": primaryColor, "--accent-dim": `${primaryColor}20` };
   return <><main className={`partner-surface min-h-[100dvh] px-4 ${!user && isBrokerageProgram(org) ? "pb-28" : "pb-16"} pt-6 sm:px-8 lg:px-10`} style={vars}><div className="mx-auto max-w-6xl">{user && membership && !isBrokerageProgram(org) && <RoleExplanation user={user} org={org} membership={membership} />}{user && membership && isBrokerageProgram(org) && ["admin", "mentor"].includes(membership.role) && <Link to={isDedicatedFultonGraceHost ? "/" : "/app"} data-testid="fulton-grace-back-to-today" className="mb-5 inline-flex min-h-10 items-center rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)]">Back to Today</Link>}<Brand org={org} labels={labelsFor(org)} />{user && membership && isBrokerageProgram(org) && <div className="mb-5"><FultonGraceJoinButton /></div>}{!user || !membership ? <PublicView org={org} goAuth={goAuth} user={user} /> : membership.role === "admin" ? <><PartnerAdminWorkspace org={org} />{isBrokerageProgram(org) && <FultonGraceRooms officeHoursOnly user={user} className="mt-5" />}<HelpRequests orgId={org.organization_id} role="admin" labels={labelsFor(org)} org={org} /></> : membership.role === "mentor" ? <ContractMentorHome org={org} /> : <MemberHome org={org} membership={membership} />}<footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-5 text-xs text-[var(--text-light)]"><span>{org.branding_mode === "co_branded" ? "UpSprint for " + org.name : org.name}</span><PoweredByUpSprint testId="program-footer-powered-by" /></footer></div></main></>;
}