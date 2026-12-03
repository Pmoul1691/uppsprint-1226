import { useCallback, useEffect, useState } from "react";
import { DoorOpen, Lock, Pencil, Plus, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSprintRoom } from "@/contexts/SprintRoomContext";
import { WorkspaceRoomRow, WorkspaceRoomSection } from "@/components/shared/WorkspaceRooms";
import { Stage1Button, StatusPill } from "@/components/shared/Stage1Components";

const API = `${process.env.REACT_APP_BACKEND_URL || ""}/api/fulton-grace/rooms`;
const TZ = "America/Chicago";
export const FOCUS_ROOM = { key: "fulton-grace", name: "Fulton Grace Focus", mode: "freeform" };

const today = () => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
};

const primaryBtn = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] disabled:cursor-not-allowed disabled:opacity-50";
const card = "rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6";

function OpenPill({ children = "Open now" }) {
  return <StatusPill tone="recovery">
    <span className="h-1.5 w-1.5 rounded-full bg-[var(--recovery)]" aria-hidden="true" />{children}
  </StatusPill>;
}

/** One click into the always-open Fulton Grace Focus room. */
export function FultonGraceJoinButton({ className = "", label = "Join Fulton Grace Focus", primary = true }) {
  const { openLiveRoom } = useSprintRoom();
  const navigate = useNavigate();
  const [state, setState] = useState("idle");
  useEffect(() => {
    setState(localStorage.getItem("ultradia-token") ? "ready" : "logged-out");
  }, []);
  const join = () => {
    if (state === "logged-out") {
      navigate(`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    openLiveRoom(FOCUS_ROOM);
  };
  if (state === "idle") return <div className={`h-11 w-48 rounded-full bg-[var(--section-tint)] ${className}`} aria-label="Loading" />;
  return <Stage1Button type="button" onClick={join} variant={primary ? "primary" : "secondary"} data-testid="button-join-fulton-grace-room" className={className}>
    <DoorOpen size={16} aria-hidden="true" /> {label}
  </Stage1Button>;
}

const formatWhen = (iso, withDay = true) => iso ? new Intl.DateTimeFormat(undefined, {
  timeZone: TZ, ...(withDay ? { weekday: "long", month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit",
}).format(new Date(iso)) : "";
const memberId = (member) => String(member.user_id);
const KIND_LABEL = { private: "Private", team: "Team" };

function RoomTypeChoice({ value, onChange }) {
  const options = [
    { kind: "private", Icon: Lock, title: "Private", detail: "Only you and the agents you invite." },
    { kind: "team", Icon: Users, title: "Team", detail: "Any Fulton Grace agent can join." },
  ];
  return <fieldset>
    <legend className="text-base font-semibold">Private or Team?</legend>
    <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {options.map(({ kind, Icon, title, detail }) => {
        const selected = value === kind;
        return <label key={kind} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${selected ? "border-[var(--app-action)] bg-[var(--accent-wash)]" : "border-[var(--border-light)] hover:border-[var(--line-strong)]"}`}>
          <input type="radio" name="fg-room-type" value={kind} checked={selected} onChange={() => onChange(kind)} className="sr-only" data-testid={`input-fg-room-type-${kind}`} />
          <Icon size={20} className={selected ? "text-app-action" : "text-[var(--text-secondary)]"} aria-hidden="true" />
          <span><span className="block font-semibold">{title}</span><span className="mt-0.5 block text-sm text-[var(--text-secondary)]">{detail}</span></span>
        </label>;
      })}
    </div>
  </fieldset>;
}

function RoomForm({ room, members, officeHoursOnly, busy, onCancel, onSubmit }) {
  const editing = Boolean(room?.id);
  const officeHours = officeHoursOnly || room?.kind === "office_hours";
  const [kind, setKind] = useState(officeHours ? "office_hours" : room?.kind || "");
  const [name, setName] = useState(room?.name || (officeHours ? "Pete's Office Hours" : ""));
  const [date, setDate] = useState(room?.recurrence?.first_date || today());
  const [time, setTime] = useState(room?.recurrence?.start_local_time || (officeHours ? "08:30" : "10:00"));
  const [weekly, setWeekly] = useState(room?.recurrence?.kind === "weekly");
  const [scheduled, setScheduled] = useState(Boolean(room?.recurrence?.first_date && room?.recurrence?.start_local_time) && !room?.instant);
  const [duration, setDuration] = useState(Number(room?.recurrence?.duration_minutes) || (officeHours ? 60 : 90));
  const [invitees, setInvitees] = useState((room?.invited_user_ids || []).map(String));
  const toggleInvite = (id) => setInvitees((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const submit = (event) => {
    event.preventDefault();
    if (!kind) return;
    onSubmit({
      name: name.trim(),
      kind,
      ...(officeHours || scheduled ? { start_date: date, start_time: time } : {}),
      duration_minutes: officeHours ? Number(duration) : Number(room?.recurrence?.duration_minutes) || 90,
      weekly,
      invited_user_ids: kind === "private" ? invitees : [],
    });
  };
  const title = editing ? "Edit room" : officeHours ? "Add an office hours session" : "Create a room";
  const input = "mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base outline-none focus:border-[var(--app-action)]";
  return <form onSubmit={submit} className="mt-4 space-y-4 rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] p-4 sm:p-5" data-testid="form-fg-room">
    <div className="flex items-start justify-between gap-3">
      <div><h3 className="font-display text-lg font-semibold">{title}</h3>{officeHours && <p className="mt-1 text-xs text-[var(--text-secondary)]">Times are Central.</p>}</div>
       <button type="button" onClick={onCancel} aria-label="Close form" data-testid="button-close-fg-room-form" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)]"><X size={18} /></button>
    </div>
    {!officeHours && (editing
      ? <p className="text-sm text-[var(--text-secondary)]">{KIND_LABEL[kind] || "Private"} room</p>
      : <RoomTypeChoice value={kind} onChange={setKind} />)}
    {(officeHours || kind) && <>
      <label className="block text-sm font-medium">Room name<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "team" ? "e.g. Listing prep" : "e.g. Pipeline review"} className={input} data-testid="input-fg-room-name" /></label>
      {officeHours ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">Date<input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} data-testid="input-fg-room-date" /></label>
        <label className="text-sm font-medium">Start time<input required type="time" value={time} onChange={(e) => setTime(e.target.value)} className={input} data-testid="input-fg-room-time" /></label>
        <label className="text-sm font-medium">Minutes<input required type="number" min="30" max="180" step="5" value={duration} onChange={(e) => setDuration(e.target.value)} className={input} data-testid="input-fg-room-duration" /></label>
      </div> : <div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scheduled} onChange={(e) => setScheduled(e.target.checked)} data-testid="input-fg-room-scheduled" /> Schedule it for later</label>
        {scheduled ? <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Date<input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} data-testid="input-fg-room-date" /></label>
          <label className="text-sm font-medium">Start time (Central)<input required type="time" value={time} onChange={(e) => setTime(e.target.value)} className={input} data-testid="input-fg-room-time" /></label>
        </div> : <p className="mt-1 text-xs text-[var(--text-secondary)]">Otherwise it opens right away.</p>}
      </div>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} data-testid="input-fg-room-weekly" /> Repeat every week</label>
      {kind === "private" && members.length > 0 && <fieldset>
        <legend className="text-sm font-medium">Invite agents <span className="font-normal text-[var(--text-secondary)]">(optional)</span></legend>
        <div className="mt-2 max-h-40 space-y-2 overflow-y-auto">
          {members.map((member) => <label key={memberId(member)} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={invitees.includes(memberId(member))} onChange={() => toggleInvite(memberId(member))} data-testid={`input-fg-invite-${memberId(member)}`} />
            {member.name || "Member"}
          </label>)}
        </div>
      </fieldset>}
    </>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={busy || !kind || !name.trim()} className={primaryBtn} data-testid="button-save-fg-room">{busy ? "Saving…" : editing ? "Save changes" : officeHours ? "Add session" : "Create room"}</button>
      <button type="button" onClick={onCancel} className="min-h-11 rounded-full px-4 py-2 text-sm font-medium text-[var(--text-secondary)]">Cancel</button>
    </div>
  </form>;
}

export default function FultonGraceRooms({ forceRestricted = false, officeHoursOnly = false, user, className = "" }) {
  const navigate = useNavigate();
  const [context, setContext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formRoom, setFormRoom] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
  const load = useCallback(async () => {
    if (!token) { setLoading(false); setError("Sign in to see Fulton Grace rooms."); return; }
    try {
      const response = await fetch(API, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(`Rooms could not be loaded (${response.status}).`);
      setContext(await response.json());
      setError("");
    } catch (err) { setError(err.message || "Rooms could not be loaded. Try again."); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => {
    let active = true;
    const refresh = () => { if (active) load(); };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [load]);
  useEffect(() => {
    if (officeHoursOnly) return undefined;
    const openCreateForm = () => setFormRoom(null);
    try {
      if (sessionStorage.getItem("upsprint-open-fg-private-room") === "true") {
        sessionStorage.removeItem("upsprint-open-fg-private-room");
        openCreateForm();
      }
    } catch { /* The inline Create a room action remains available. */ }
    window.addEventListener("upsprint:open-fg-private-room-form", openCreateForm);
    return () => window.removeEventListener("upsprint:open-fg-private-room-form", openCreateForm);
  }, [officeHoursOnly]);
  const mutate = async (method, id, payload) => {
    setBusy(true); setError(""); setFeedback("");
    try {
      const response = await fetch(id ? `${API}/${encodeURIComponent(id)}` : API, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(typeof detail.detail === "string" ? detail.detail : `Room update failed (${response.status}).`);
      }
      setFormRoom(undefined);
      setFeedback(method === "DELETE" ? "Room cancelled." : "Room saved.");
      await load();
    } catch (err) { setError(err.message || "Room could not be saved."); }
    finally { setBusy(false); }
  };

  const canManage = Boolean(context?.can_manage);
  const member = context?.is_member === true || canManage;
  const rooms = context?.rooms || [];
  const officeHours = rooms.filter((room) => room.kind === "office_hours")
    .sort((a, b) => Date.parse(a.next_occurrences?.[0] || 0) - Date.parse(b.next_occurrences?.[0] || 0));
  const ownRooms = rooms.filter((room) => room.kind === "private" || room.kind === "team");
  const isOwner = (room) => String(room.owner_user_id) === String(user?.user_id || user?.id);
  const canEdit = (room) => Boolean(room.can_edit) && isOwner(room) && (room.kind !== "office_hours" || canManage);
  const openJoin = (room) => navigate(`/join/${room.id}`);

  const ownerControls = (room) => canEdit(room) && <>
    <button type="button" onClick={() => setFormRoom(room)} aria-label={`Edit ${room.name}`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)]" data-testid={`button-edit-fg-room-${room.id}`}><Pencil size={16} /></button>
    <button type="button" onClick={() => setPendingDelete((id) => id === room.id ? null : room.id)} className="min-h-11 rounded-full px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--section-tint)]" data-testid={`button-cancel-fg-room-${room.id}`}>Cancel</button>
  </>;
  const confirmDelete = (room) => pendingDelete === room.id && <p className="mt-2 text-sm text-[var(--text-secondary)]">Cancel this room? <button type="button" onClick={() => { mutate("DELETE", room.id); setPendingDelete(null); }} className="min-h-11 rounded-full px-2 font-semibold text-[var(--status-error)] underline underline-offset-2" data-testid={`button-confirm-cancel-fg-room-${room.id}`}>Yes, cancel it</button><button type="button" onClick={() => setPendingDelete(null)} className="ml-3 min-h-11 rounded-full px-2 underline underline-offset-2" data-testid={`button-keep-fg-room-${room.id}`}>Keep it</button></p>;

  const officeHoursRow = (room) => {
    const next = room.next_occurrences?.[0];
    return <WorkspaceRoomRow key={room.id} testId={`fg-room-${room.id}`} title={room.name}
      meta={room.open_now && <OpenPill />}
      description={<><span className="block text-[var(--ink)]" data-testid={`fg-room-schedule-${room.id}`}>{room.schedule_label || formatWhen(next)}</span>{room.open_now ? "Happening now. Click Join to hop on video." : next ? `Next: ${formatWhen(next)}. Click Join when it opens.` : "No upcoming sessions."}{confirmDelete(room)}</>}
      joinLabel={room.open_now ? "Join now" : next ? `Opens ${formatWhen(next).split(",")[0]}` : "Join"}
      joinTestId={`button-join-fg-scheduled-${room.id}`}
      onJoin={() => openJoin(room)} joinDisabled={!room.open_now}
      controls={ownerControls(room)} />;
  };

  const ownRoomRow = (room) => {
    const next = room.next_occurrences?.[0];
    const status = room.open_now ? null : room.instant ? "Ended" : next ? `Next: ${formatWhen(next)}` : "No upcoming time";
    return <WorkspaceRoomRow key={room.id} testId={`fg-room-${room.id}`} title={room.name}
      meta={<><span className="inline-flex items-center gap-1 rounded-full bg-[var(--section-tint)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">{room.kind === "team" ? <Users size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}{KIND_LABEL[room.kind]}</span>{room.open_now && <OpenPill />}</>}
      description={<>{status}{confirmDelete(room)}</>}
      joinLabel="Join" joinTestId={`button-join-fg-scheduled-${room.id}`} onJoin={() => openJoin(room)} controls={ownerControls(room)} />;
  };

  if (loading) return <section className={`space-y-4 ${className}`} data-testid="fg-rooms-loading"><div className="h-24 rounded-2xl bg-[var(--section-tint)]" /><div className="h-28 rounded-2xl bg-[var(--section-tint)]" /></section>;
  if (!member && !forceRestricted) return null;
  const form = formRoom !== undefined && <RoomForm room={formRoom} members={context?.members || []} officeHoursOnly={officeHoursOnly || formRoom?.kind === "office_hours"} busy={busy} onCancel={() => setFormRoom(undefined)} onSubmit={(payload) => mutate(formRoom?.id ? "PUT" : "POST", formRoom?.id, payload)} />;

  const editingOfficeHours = officeHoursOnly || formRoom?.kind === "office_hours";
  return <section className={`space-y-5 ${className}`} data-testid="fulton-grace-rooms">
    {(!forceRestricted || member) && !officeHoursOnly && <div className={card} data-testid="fg-focus-room">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-2xl font-semibold">Fulton Grace Focus</h2><OpenPill>Open 24 hours</OpenPill></div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Work alongside other Fulton Grace agents. Drop in any time. Camera and mic start off.</p>
        </div>
        <FultonGraceJoinButton label="Join now" className="shrink-0" primary={formRoom === undefined} />
      </div>
    </div>}
    {error && <div role="alert" className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/5 p-3 text-sm text-[var(--status-error)]"><p>{error}</p><button type="button" onClick={load} className="mt-2 font-semibold underline underline-offset-2" data-testid="button-retry-fg-rooms">Try again</button></div>}
    {feedback && <p role="status" className="text-sm text-[var(--text-secondary)]">{feedback}</p>}
    {forceRestricted && !member && !error && <p className="rounded-xl border border-[var(--border-light)] p-4 text-sm text-[var(--text-secondary)]">Sign in with your @fultongrace.com email to see office hours and your rooms. Fulton Grace membership is required.</p>}
    {(!forceRestricted || member) && <>
      <WorkspaceRoomSection title="Office hours" testId="fg-office-hours"
        action={canManage && <button type="button" onClick={() => setFormRoom({ kind: "office_hours" })} className="min-h-11 rounded-full px-2 text-sm font-semibold text-app-action underline underline-offset-4" data-testid="button-add-fg-office-hours">Add a session</button>}>
        {officeHours.length ? <div className="space-y-4">{officeHours.map(officeHoursRow)}</div> : <p className="text-sm text-[var(--text-secondary)]">No office hours scheduled.</p>}
        {editingOfficeHours && form}
      </WorkspaceRoomSection>
      {!officeHoursOnly && <WorkspaceRoomSection title="Your rooms" description="Rooms you made or were invited to, plus Team rooms." testId="fg-your-rooms"
        action={<Stage1Button type="button" onClick={() => setFormRoom(null)} data-testid="button-create-fg-private"><Plus size={16} aria-hidden="true" /> Create a room</Stage1Button>}>
        {!editingOfficeHours && form}
        {ownRooms.length ? <div className="mt-2">{ownRooms.map(ownRoomRow)}</div> : formRoom === undefined && <p className="mt-3 text-sm text-[var(--text-secondary)]">No rooms yet. Make a Private room for you and invited agents, or a Team room anyone at Fulton Grace can join.</p>}
      </WorkspaceRoomSection>}
    </>}
  </section>;
}
