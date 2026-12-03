import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authFetch } from "@/lib/queryClient";
import { toast } from "@/lib/toast";
import { CalendarDays, Clock3, Edit3, ExternalLink, Plus, Users, X } from "lucide-react";
import { BrandText } from "./Logo";
import { deferWithUndo } from '@/lib/undoableAction';

const ACCENTS = {
  ember: { ink: "#9B4E35", wash: "#F5E8E1", line: "#D9A995" },
  sage: { ink: "#5E7A5B", wash: "#EDF1EC", line: "#B7C8B4" },
  plum: { ink: "#79566F", wash: "#F1EAF0", line: "#CDB8CA" },
};

const emptyForm = {
  title: "", summary: "", description: "", audience: "",
  start_date: "", end_date: "", destination_type: "none",
  accent: "ember",
};

const formatDate = (value) => {
  if (!value) return "No date set";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

function Field({ label, children, hint }) {
  return <label className="block">
    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-[var(--text-light)]"><BrandText>{hint}</BrandText></span>}
  </label>;
}

function DialogShell({ testId, labelledBy, onClose, children, maxHeight = "max-h-[90dvh]" }) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement;
    const panel = panelRef.current;
    const focusableSelector = [
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[href]",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");

    const focusFirst = () => {
      const preferred = panel?.querySelector("[data-autofocus]");
      const first = preferred || panel?.querySelector(focusableSelector);
      (first || panel)?.focus();
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(panel.querySelectorAll(focusableSelector));
      if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    focusFirst();
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      } else {
        const main = document.querySelector("main");
        if (main) {
          if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
          main.focus({ preventScroll: true });
        }
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-theme-ink/30 p-0 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`${maxHeight} w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-6 outline-none sm:rounded-3xl sm:p-8`}
        data-testid={testId}
      >
        {children}
      </div>
    </div>
  );
}

function ExperienceForm({ initial, pending, onCancel, onSubmit }) {
  const [form, setForm] = useState({ ...emptyForm, ...initial });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.summary.trim()) return;
    onSubmit({ ...form, title: form.title.trim(), summary: form.summary.trim() });
  };
  return <form onSubmit={submit} className="space-y-4" data-testid="experience-form">
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Title"><input data-testid="input-experience-title" className="input" value={form.title} onChange={(e) => set("title", e.target.value)} required /></Field>
      <Field label="Who it is for"><input data-testid="input-experience-audience" className="input" value={form.audience} onChange={(e) => set("audience", e.target.value)} placeholder="e.g. Product leads" /></Field>
    </div>
    <Field label="One-line invitation"><input data-testid="input-experience-summary" className="input" value={form.summary} onChange={(e) => set("summary", e.target.value)} required placeholder="A clear reason to join" /></Field>
    <Field label="What to expect"><textarea data-testid="input-experience-description" className="input min-h-28 resize-y" value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Give members enough context to decide." /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Starts"><input data-testid="input-experience-start-date" type="date" className="input" value={form.start_date || ""} onChange={(e) => set("start_date", e.target.value)} /></Field>
      <Field label="Ends"><input data-testid="input-experience-end-date" type="date" className="input" value={form.end_date || ""} onChange={(e) => set("end_date", e.target.value)} /></Field>
    </div>
    <Field label="After joining, open" hint="Members open the existing UpSprint.io destination. This experience does not copy or change their work.">
      <select data-testid="select-experience-destination" className="input" value={form.destination_type} onChange={(e) => set("destination_type", e.target.value)}>
        <option value="none">No destination</option><option value="sprint_rooms">Sprint Rooms</option><option value="sprint_plans">Sprint Plans</option><option value="operating_plans">My Plan</option>
      </select>
    </Field>
    <Field label="Accent">
      <div className="flex flex-wrap gap-2" role="radiogroup">
        {Object.entries(ACCENTS).map(([key, colors]) => <button type="button" key={key} data-testid={`accent-${key}`} onClick={() => set("accent", key)} className={`rounded-full border px-3 py-2 text-sm font-semibold capitalize transition-colors ${form.accent === key ? "ring-2 ring-offset-2 ring-[var(--app-action)]" : ""}`} style={{ color: colors.ink, backgroundColor: colors.wash, borderColor: colors.line }}>{key}</button>)}
      </div>
    </Field>
    <div className="flex justify-end gap-2 border-t border-[var(--border-light)] pt-4">
      <button type="button" data-testid="button-cancel-experience" onClick={onCancel} className="btn-secondary">Cancel</button>
      <button type="submit" data-testid="button-save-experience" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save draft"}</button>
    </div>
  </form>;
}

function ExperienceCard({ experience, onInspect, onJoin, onLeave, onEdit, onPublish, onUnpublish, onArchive, onLaunch, pending }) {
  const colors = ACCENTS[experience.accent] || ACCENTS.ember;
  const isAdmin = !!experience.is_admin;
  const joined = experience.enrollment_status === "active";
  const dateLabel = experience.start_date ? `${formatDate(experience.start_date)}${experience.end_date ? ` – ${formatDate(experience.end_date)}` : ""}` : "Dates to be announced";
  return <article className="group relative overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-[var(--shadow-sm)] transition-transform hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)]" data-testid={`experience-card-${experience.experience_id}`}>
    <div className="h-1.5" style={{ backgroundColor: colors.ink }} />
    <div className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em]">
          <span className="rounded-full px-2.5 py-1" style={{ color: colors.ink, backgroundColor: colors.wash }}>{experience.availability}</span>
          {experience.status === "draft" && <span className="rounded-full bg-[var(--section-tint)] px-2.5 py-1 text-[var(--text-secondary)]">Draft</span>}
        </div>
        <span className="text-xs text-[var(--text-light)]">{experience.team_name}</span>
      </div>
      <button type="button" data-testid={`button-inspect-experience-${experience.experience_id}`} onClick={onInspect} className="mt-5 text-left">
        <h2 className="font-display text-2xl leading-tight text-[var(--ink)]">{experience.title}</h2>
        <p className="mt-2 text-sm font-medium leading-6 text-[var(--text-secondary)]">{experience.summary}</p>
      </button>
      <div className="mt-5 space-y-2 text-sm text-[var(--text-secondary)]">
        <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4" style={{ color: colors.ink }} />{dateLabel}</div>
        {experience.audience && <div className="flex items-center gap-2"><Users className="h-4 w-4" style={{ color: colors.ink }} />{experience.audience}</div>}
      </div>
      <div className="mt-5 flex items-center justify-between border-t border-[var(--border-light)] pt-4">
        <span className={`text-sm font-semibold ${joined ? "text-[var(--status-success)]" : "text-[var(--text-secondary)]"}`}>{joined ? "You’re taking part" : `${experience.participant_count || 0} participating`}</span>
        <div className="flex items-center gap-2">
          {isAdmin && <button type="button" data-testid={`button-edit-experience-${experience.experience_id}`} onClick={onEdit} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--section-tint)]" title="Edit experience"><Edit3 className="h-4 w-4" /></button>}
          {experience.status === "published" && experience.availability !== "ended" && (joined ? <button type="button" data-testid={`button-leave-experience-${experience.experience_id}`} disabled={pending} onClick={onLeave} className="btn-secondary">Leave</button> : <button type="button" data-testid={`button-join-experience-${experience.experience_id}`} disabled={pending || experience.status !== "published"} onClick={onJoin} className="btn-primary">{pending ? "Joining…" : "Join"}</button>)}
          {joined && <button type="button" data-testid={`button-launch-experience-${experience.experience_id}`} onClick={onLaunch} disabled={!experience.destination?.available || experience.destination?.type === "none"} className="inline-flex items-center gap-1 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45" title={!experience.destination?.available ? "This destination is not available yet" : "Open destination"}><ExternalLink className="h-4 w-4" />Open</button>}
        </div>
      </div>
      {isAdmin && <div className="mt-4 flex flex-wrap gap-2">
        {experience.status === "draft" ? <button type="button" data-testid={`button-publish-experience-${experience.experience_id}`} onClick={onPublish} className="text-xs font-semibold text-[var(--app-action)]">Publish</button> : <button type="button" data-testid={`button-unpublish-experience-${experience.experience_id}`} onClick={onUnpublish} className="text-xs font-semibold text-[var(--text-secondary)]">Unpublish</button>}
        <button type="button" data-testid={`button-archive-experience-${experience.experience_id}`} onClick={onArchive} className="text-xs font-semibold text-[var(--status-error)]">Archive</button>
      </div>}
    </div>
  </article>;
}

export default function ExperiencesPage({ user, onNavigate }) {
  const queryClient = useQueryClient();
  const userId = user?.user_id || user?.id || "current";
  const key = ["experiences", userId];
  const [selected, setSelected] = useState(null);
  const [editing, setEditing] = useState(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: key, queryFn: () => authFetch("/api/experiences"), staleTime: 30_000 });
  const { data: selectedData, isLoading: selectedLoading } = useQuery({
    queryKey: ["experience", userId, selected?.experience_id],
    queryFn: () => authFetch(`/api/experiences/${selected.experience_id}`),
    enabled: !!selected?.experience_id,
  });
  const experiences = useMemo(() => data?.experiences || [], [data]);
  const team = data?.team;
  const canAdmin = !!team?.is_admin;
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });
  const mutation = useMutation({
    mutationFn: ({ id, method, payload }) => authFetch(id ? `/api/experiences/${id}` : "/api/experiences", { method, body: payload ? JSON.stringify(payload) : undefined }),
    onSuccess: (result, variables) => {
      const changed = result?.experience;
      if (changed) {
        queryClient.setQueryData(key, (current) => {
          if (!current) return current;
          const exists = current.experiences.some((item) => item.experience_id === changed.experience_id);
          return {
            ...current,
            experiences: exists
              ? current.experiences.map((item) => item.experience_id === changed.experience_id ? changed : item)
              : [changed, ...current.experiences],
          };
        });
        queryClient.setQueryData(["experience", userId, changed.experience_id], { experience: changed });
      } else if (variables.method === "DELETE" && variables.id && !variables.id.includes("/")) {
        queryClient.setQueryData(key, (current) => current ? {
          ...current,
          experiences: current.experiences.filter((item) => item.experience_id !== variables.id),
        } : current);
      }
      invalidate();
      setEditing(null);
      toast.success("Experience updated.");
    },
    onError: () => toast.error("That change could not be saved. Try again."),
  });
  const act = (id, method, suffix = "", payload) => mutation.mutate({ id: id ? `${id}${suffix}` : null, method, payload });
  const save = (payload) => editing ? act(editing.experience_id, "PUT", "", payload) : act(null, "POST", "", payload);
  const archive = async (id) => { if (await deferWithUndo("Experience archived. Members will no longer see it.")) mutation.mutate({ id, method: "DELETE" }); };
  const launch = (experience) => {
    const destination = experience.destination;
    if (!destination?.available) return toast.error("That destination is not available yet.");
    if (destination.type !== "none" && destination.tab) onNavigate?.(destination.tab);
  };
  return <section className="mx-auto max-w-6xl px-1 pb-12" data-testid="experiences-page">
    <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div><p className="text-section-label">Team practice</p><h1 className="mt-2 font-display text-4xl tracking-tight text-[var(--ink)]">Experiences</h1><p className="mt-2 max-w-xl text-base leading-7 text-[var(--text-secondary)]">A thoughtful invitation to do focused work with the people around you.</p></div>
      {canAdmin && <button type="button" data-testid="button-create-experience" onClick={() => setEditing({})} className="btn-primary self-start sm:self-auto"><Plus className="h-4 w-4" />Create experience</button>}
    </div>
    {team?.team_name && <div className="mb-6 flex items-center gap-2 text-sm text-[var(--text-secondary)]"><span className="h-2 w-2 rounded-full bg-[var(--app-action)]" />{team.team_name}<span className="text-[var(--text-light)]">·</span>{experiences.length} invitations</div>}
    {isLoading && <div className="grid gap-5 md:grid-cols-2"><div className="h-64 animate-pulse rounded-2xl bg-[var(--section-tint)]" /><div className="h-64 animate-pulse rounded-2xl bg-[var(--section-tint)]" /></div>}
    {isError && <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-10 text-center"><p className="font-semibold text-[var(--ink)]">Experiences are taking a moment.</p><p className="mt-2 text-sm text-[var(--text-secondary)]">We couldn’t load your team’s invitations.</p><button type="button" data-testid="button-retry-experiences" onClick={refetch} className="btn-secondary mt-5">Try again</button></div>}
    {!isLoading && !isError && experiences.length === 0 && <div className="rounded-2xl border border-dashed border-[var(--border-light)] bg-[var(--surface)] px-6 py-16 text-center"><Clock3 className="mx-auto h-8 w-8 text-[var(--app-action)]" /><h2 className="mt-4 font-display text-2xl text-[var(--ink)]">Nothing to join yet</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--text-secondary)]">{canAdmin ? "Create a small, specific invitation for your team." : "When your team creates an experience, it will appear here."}</p></div>}
    {!isLoading && !isError && experiences.length > 0 && <div className="grid gap-5 md:grid-cols-2">{experiences.map((experience) => <ExperienceCard key={experience.experience_id} experience={experience} pending={mutation.isPending} onInspect={() => setSelected(experience)} onEdit={() => setEditing(experience)} onJoin={() => act(experience.experience_id, "POST", "/join")} onLeave={() => act(experience.experience_id, "DELETE", "/join")} onPublish={() => act(experience.experience_id, "POST", "/publish")} onUnpublish={() => act(experience.experience_id, "POST", "/unpublish")} onArchive={() => archive(experience.experience_id)} onLaunch={() => launch(experience)} />)}</div>}
    {selected && <DialogShell testId="experience-detail-dialog" labelledBy="experience-detail-title" onClose={() => setSelected(null)}><div className="flex justify-between gap-4"><div><p className="text-section-label">{(selectedData?.experience || selected).team_name}</p><h2 id="experience-detail-title" className="mt-2 font-display text-3xl text-[var(--ink)]">{(selectedData?.experience || selected).title}</h2></div><button type="button" data-autofocus aria-label="Close experience details" data-testid="button-close-experience-detail" onClick={() => setSelected(null)} className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-[var(--section-tint)]"><X className="h-5 w-5" /></button></div>{selectedLoading ? <div className="mt-6 h-24 rounded-xl bg-[var(--section-tint)]" /> : <p className="mt-5 whitespace-pre-wrap text-base leading-7 text-[var(--text-secondary)]">{(selectedData?.experience || selected).description || (selectedData?.experience || selected).summary}</p>}<div className="mt-6 flex items-center justify-between border-t border-[var(--border-light)] pt-5"><span className="text-sm text-[var(--text-secondary)]">{(selectedData?.experience || selected).participant_count || 0} participating</span><button type="button" data-testid="button-detail-close" onClick={() => setSelected(null)} className="btn-secondary">Done</button></div></DialogShell>}
    {editing && <DialogShell testId="experience-edit-dialog" labelledBy="experience-form-title" onClose={() => setEditing(null)} maxHeight="max-h-[94dvh]"><div className="mb-6 flex justify-between"><div><p className="text-section-label">{editing.experience_id ? "Edit invitation" : "New invitation"}</p><h2 id="experience-form-title" className="mt-2 font-display text-3xl text-[var(--ink)]">{editing.experience_id ? "Shape the invitation" : "Invite your team in"}</h2></div><button type="button" data-autofocus aria-label="Close experience form" data-testid="button-close-experience-form" onClick={() => setEditing(null)} className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-[var(--section-tint)]"><X className="h-5 w-5" /></button></div><ExperienceForm initial={editing} pending={mutation.isPending} onCancel={() => setEditing(null)} onSubmit={save} /></DialogShell>}
  </section>;
}