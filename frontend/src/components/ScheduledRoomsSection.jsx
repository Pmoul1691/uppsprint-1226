import React, { useCallback, useEffect, useState } from "react";
import { toast } from '@/lib/toast';
import { useNavigate } from "react-router-dom";
import { Calendar, Copy, Plus, Trash2, Users, DoorOpen } from "lucide-react";
import ScheduleRoomModal from "./ScheduleRoomModal";
import CreateRoomNowButton from "./CreateRoomNowButton";
import { deferWithUndo } from '@/lib/undoableAction';

/**
 * ScheduledRoomsSection, owner-side list of recurring/one-off Sprint Rooms.
 * Rendered on the public Sprint Rooms page (/rooms) for signed-in users. Shows
 * the next 3 occurrences, the join link, and a one-click "Add to calendar"
 * (ICS download) for each. Requires an auth token, only mount it when a user
 * is logged in.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const fmtLocal = (iso) => {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso;
  }
};

const recurrenceLabel = (rec) => {
  if (!rec) return "";
  if (rec.kind === "once") return `One-time · ${rec.first_date}`;
  if (rec.kind === "daily") return `Every weekday at ${rec.start_local_time}`;
  if (rec.kind === "weekly") {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const days = (rec.days_of_week || []).map((d) => names[d]).join("/");
    return `Every ${days || "week"} at ${rec.start_local_time}`;
  }
  return rec.kind;
};

/**
 * Given a list of upcoming session start ISO strings + sprint duration in
 * minutes, return whether the host can enter NOW and a human label for when
 * the next session opens.
 *
 * Open window: 5 min before session_start through session_start + duration.
 * Outside that window, the button still works (early-bird entry) but is
 * styled secondary and labeled "Starts in 2h 14m".
 */
const computeJoinState = (occurrences, durationMin = 90) => {
  if (!occurrences || occurrences.length === 0) return { open: false, label: "No upcoming Sprints" };
  const now = Date.now();
  const fiveMin = 5 * 60 * 1000;
  for (const iso of occurrences) {
    const start = new Date(iso).getTime();
    const end = start + durationMin * 60 * 1000;
    if (now >= start - fiveMin && now <= end) {
      return { open: true, label: now < start ? "Opens in 5 min" : "Live now" };
    }
    if (now < start - fiveMin) {
      const ms = start - now;
      const hours = Math.floor(ms / 3_600_000);
      const minutes = Math.floor((ms % 3_600_000) / 60_000);
      const label = hours > 0 ? `Starts in ${hours}h ${minutes}m` : `Starts in ${minutes}m`;
      return { open: false, label };
    }
  }
  return { open: false, label: "No upcoming Sprints" };
};

const ScheduledRoomsSection = () => {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [invitingRoomId, setInvitingRoomId] = useState(null);
  const [inviteEmails, setInviteEmails] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState("");
  // Tick every 30s so the "Starts in 2h 14m" label and the open/closed
  // styling of the Enter button stay accurate without a refresh.
  const [, setNowTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNowTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const fetchRooms = useCallback(async () => {
    const t = localStorage.getItem("ultradia-token");
    if (!t) { setLoading(false); return; }
    try {
      const r = await fetch(`${API_URL}/api/scheduled-rooms`, { headers: { Authorization: `Bearer ${t}` } });
      if (!r.ok) return;
      const j = await r.json();
      setRooms(j.scheduled_rooms || []);
    } catch (e) {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchRooms(); }, [fetchRooms]);

  const handleCreated = () => {
    fetchRooms();
  };

  const sendInvitations = async (event, room) => {
    event.preventDefault();
    const emails = [...new Set(inviteEmails.split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
    if (!emails.length) { setInviteFeedback("Enter at least one email address."); return; }
    setInviteBusy(true);
    setInviteFeedback("");
    try {
      const response = await fetch(`${API_URL}/api/scheduled-rooms/${encodeURIComponent(room.id)}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("ultradia-token")}` },
        body: JSON.stringify({ emails }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = data.detail;
        throw new Error(typeof detail === "string" ? detail : "Check the email addresses and try again.");
      }
      if (data.sent > 0) {
        setInviteEmails((data.failed_emails || []).join(", "));
        setInviteFeedback(`${data.sent} calendar invitation${data.sent === 1 ? "" : "s"} sent.${data.failed ? ` ${data.failed} could not be sent. Try again.` : ""}`);
        fetchRooms();
      } else if (data.failed) {
        setInviteFeedback("The invitation could not be sent. Check the address and try again.");
      } else if (data.pending) {
        setInviteFeedback("An invitation is already being sent. Check back in a few minutes.");
      } else {
        setInviteFeedback("That person has already been invited to this room.");
      }
    } catch (error) {
      setInviteFeedback(error.message || "The invitation could not be sent.");
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCancel = async (id) => {
    if (!(await deferWithUndo('Scheduled room cancelled.'))) return;
    try {
      const t = localStorage.getItem("ultradia-token");
      const r = await fetch(`${API_URL}/api/scheduled-rooms/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${t}` } });
      if (!r.ok) throw new Error("Failed");
      toast.success("Scheduled room cancelled.");
      fetchRooms();
    } catch (e) {
      toast.error("Could not cancel.");
    }
  };

  const handleCopyLink = (url) => {
    navigator.clipboard?.writeText(url);
    toast.success("Join link copied.");
  };

  const handleEnterRoom = (room) => {
    const url = `/join/${room.id}${!room.organization_name && room.share_token ? `?t=${room.share_token}` : ""}`;
    navigate(url);
  };

  const handleAddToCalendar = (room) => {
    const url = `${API_URL}/api/scheduled-rooms/${room.id}/ics${!room.organization_name && room.share_token ? `?t=${room.share_token}` : ""}`;
    window.open(url, "_blank");
  };

  return (
    <section data-testid="scheduled-rooms-section">
      <div className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <div>
          <p className="text-[10px] tracking-[0.2em] font-semibold text-app-action">YOUR ROOMS</p>
          <h2 className="mt-1 font-heading text-2xl font-semibold text-[var(--ink)]">
            Recurring sprints
          </h2>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <CreateRoomNowButton variant="inline" authed />
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors shadow-sm"
            data-testid="schedule-room-open-btn"
          >
            <Plus className="h-4 w-4" />
            Schedule a room
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-24 animate-pulse rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]" />
      ) : rooms.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-8 text-center">
          <p className="text-base font-medium text-[var(--ink)]">No scheduled rooms yet.</p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--text-secondary)]">
            Pick a time. Invite the people you want to show up with. They get a calendar reminder. You all show up. The room runs itself.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {rooms.map((r, index) => {
            const showOrgHeading = r.organization_name && rooms.findIndex((room) => room.organization_name === r.organization_name) === index;
            return <React.Fragment key={r.id}>
            {showOrgHeading && <div className="col-span-full border-b border-[var(--border-light)] pb-1 pt-3 first:pt-0"><h3 className="text-sm font-semibold text-[var(--ink)]" data-testid={`scheduled-room-organization-${r.organization_name}`}>{r.organization_name}</h3></div>}
            <article className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-sm" data-testid={`scheduled-room-${r.id}`}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-semibold text-[var(--ink)]">{r.name}</h3>
                    <span className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full border ${
                      r.privacy === "shareable"
                        ? "text-app-action bg-app-action/10 border-app-action/30"
                        : "border-theme-text-primary/30 bg-theme-text-primary/10 text-[var(--text-secondary)]"
                    }`}>
                      {r.privacy === "shareable" ? "Shareable" : "Private"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-light)]">{recurrenceLabel(r.recurrence)} · {r.recurrence?.duration_minutes || 90} min</p>
                  {r.description && <p className="mt-2 text-sm text-[var(--text-secondary)]">{r.description}</p>}
                </div>
                {!r.organization_name && <button
                  onClick={() => handleCancel(r.id)}
                  className="rounded-full p-1.5 text-[var(--text-light)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--status-error)]"
                  data-testid={`scheduled-room-cancel-${r.id}`}
                  aria-label="Cancel"
                >
                  <Trash2 className="h-4 w-4" />
                </button>}
              </div>

              {r.next_occurrences && r.next_occurrences.length > 0 && (
                <div className="mt-4 border-t border-[var(--section-tint)] pt-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-app-action mb-2">Upcoming Sprints</p>
                  <ul className="space-y-1">
                    {r.next_occurrences.slice(0, 3).map((occ, i) => (
                      <li key={i} className="text-sm tabular-nums text-[var(--text-secondary)]">{fmtLocal(occ)}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--section-tint)] pt-4">
                {(() => {
                  const joinState = computeJoinState(r.next_occurrences, r.recurrence?.duration_minutes || 90);
                  return (
                    <button
                      onClick={() => handleEnterRoom(r)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors shadow-sm ${
                        joinState.open
                          ? "bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover ring-2 ring-app-action/30"
                          : "border border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action hover:text-app-action"
                      }`}
                      data-testid={`scheduled-room-enter-${r.id}`}
                      title={joinState.open ? "Enter the room now" : "You can still enter early"}
                    >
                      <DoorOpen className="h-3.5 w-3.5" />
                      {joinState.open ? (joinState.label === "Live now" ? "Enter now · live" : "Enter the room") : "Enter the room"}
                      {!joinState.open && <span className="ml-0.5 text-[10px] font-normal text-[var(--text-light)]">· {joinState.label}</span>}
                    </button>
                  );
                })()}
                <button
                  onClick={() => handleAddToCalendar(r)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-app-action"
                  data-testid={`scheduled-room-ics-${r.id}`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Add to my calendar
                </button>
                {!r.organization_name && r.privacy === "shareable" && r.join_url && (
                  <button
                    onClick={() => handleCopyLink(r.join_url)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-app-action"
                    data-testid={`scheduled-room-copy-${r.id}`}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy join link
                  </button>
                )}
                {!r.organization_name && r.privacy === "private" && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-light)]">
                    <Users className="h-3.5 w-3.5" />
                    {(r.invitees || []).length} invitee{(r.invitees || []).length === 1 ? "" : "s"}
                  </span>
                )}
                {!r.organization_name && r.next_occurrences?.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { setInvitingRoomId(invitingRoomId === r.id ? null : r.id); setInviteEmails(""); setInviteFeedback(""); }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-app-action hover:border-app-action"
                    data-testid={`scheduled-room-invite-${r.id}`}
                    aria-expanded={invitingRoomId === r.id}
                  >
                    <Users className="h-3.5 w-3.5" /> Invite by email
                  </button>
                )}
              </div>
              {!r.organization_name && invitingRoomId === r.id && (
                <form onSubmit={(event) => sendInvitations(event, r)} className="mt-4 border-t border-[var(--section-tint)] pt-4 space-y-2">
                  <label htmlFor={`room-invite-email-${r.id}`} className="block text-sm font-semibold text-[var(--ink)]">Who should join?</label>
                  <input
                    id={`room-invite-email-${r.id}`}
                    type="text"
                    required
                    value={inviteEmails}
                    onChange={(event) => setInviteEmails(event.target.value)}
                    placeholder="steve@example.com"
                    className="w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
                    data-testid={`scheduled-room-invite-email-${r.id}`}
                  />
                  <p className="text-xs text-[var(--text-secondary)]">We'll email a calendar invitation with the UpSprint join link. Their calendar may ask them to accept it.</p>
                  {inviteFeedback && <p role="status" className="text-sm text-[var(--text-secondary)]" data-testid={`scheduled-room-invite-feedback-${r.id}`}>{inviteFeedback}</p>}
                  <button type="submit" disabled={inviteBusy} className="rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-60" data-testid={`scheduled-room-send-invite-${r.id}`}>{inviteBusy ? "Sending…" : "Send invitation"}</button>
                </form>
              )}
            </article>
            </React.Fragment>;
          })}
        </div>
      )}

      <ScheduleRoomModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={handleCreated}
      />
    </section>
  );
};

export default ScheduledRoomsSection;
