import React, { useState } from "react";
import { toast } from '@/lib/toast';
import { X } from "lucide-react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

/**
 * ScheduleRoomModal, owner-side dialog for creating a new scheduled Sprint Room.
 *
 * Props:
 *   isOpen, onClose, onCreated(room), onCreated receives the API response
 *   including next_occurrences + join_url + invite_result so the caller can
 *   show a toast and refresh the list.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const DOW = [
  { v: 0, label: "M" }, { v: 1, label: "T" }, { v: 2, label: "W" },
  { v: 3, label: "T" }, { v: 4, label: "F" }, { v: 5, label: "S" }, { v: 6, label: "S" },
];

const todayISO = () => new Date().toISOString().slice(0, 10);
const plusDaysISO = (n) => {
  const d = new Date(); d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const guessTZ = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
};

const ScheduleRoomModal = ({ isOpen, onClose, onCreated }) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState("shareable");
  const [kind, setKind] = useState("weekly"); // once | daily | weekly
  const [days, setDays] = useState([1, 3]); // Mon/Wed defaults
  const [startTime, setStartTime] = useState("09:00");
  const [duration, setDuration] = useState(90);
  const [firstDate, setFirstDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(plusDaysISO(60));
  const [invitees, setInvitees] = useState("");
  const [category, setCategory] = useState("misc");
  const [busy, setBusy] = useState(false);

  const toggleDay = (d) => {
    setDays((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort());
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Give the room a name.");
    if (kind === "weekly" && days.length === 0) return toast.error("Pick at least one day of the week.");
    setBusy(true);
    const payload = {
      name: name.trim(),
      description: description.trim() || null,
      privacy,
      category: category || null,
      recurrence: {
        kind,
        days_of_week: kind === "weekly" ? days : [],
        start_local_time: startTime,
        timezone: guessTZ(),
        duration_minutes: Number(duration) || 90,
        first_date: firstDate,
        end_date: kind === "once" ? firstDate : endDate,
      },
      invitees: invitees.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean),
    };
    try {
      const t = localStorage.getItem("ultradia-token");
      const r = await fetch(`${API_URL}/api/scheduled-rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(
          Array.isArray(err.detail)
            ? "Check the email addresses and session dates, then try again."
            : err.detail?.message || err.detail || `Failed (${r.status})`
        );
      }
      const data = await r.json();
      const sent = data?.invite_result?.sent || 0;
      if (data?.invite_result?.failed) {
        toast.error("Room created, but some invitations weren't sent. Open the room to retry.");
      } else {
        toast.success(sent > 0 ? `Room created. ${sent} invite${sent > 1 ? "s" : ""} sent.` : "Room created.");
      }
      onCreated?.(data);
      // Reset
      setName(""); setDescription(""); setInvitees("");
      onClose?.();
    } catch (e) {
      toast.error(typeof e?.message === "string" ? e.message : "Could not create room.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose?.(); }}
      title="Schedule a Sprint Room"
      description="Choose when this room meets and who to invite."
      overlayClassName="fixed inset-0 z-[120] flex items-center justify-center bg-theme-ink/70 backdrop-blur-sm p-4 overflow-y-auto"
      className="relative w-full max-w-xl my-8 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-[var(--shadow-lg)] overflow-hidden"
      overlayTestId="schedule-room-modal"
      dismissOnOutside={false}
    >
        <button
          onClick={onClose}
          aria-label="Close scheduled room form"
          className="absolute top-3 right-3 text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors p-1.5 rounded-full hover:bg-[var(--section-tint)]"
          data-testid="schedule-room-close"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="px-6 pt-6 pb-4 border-b border-[var(--border-light)] bg-[var(--surface)]">
          <p className="text-[10px] tracking-[0.2em] font-semibold text-app-action">SCHEDULE A SPRINT ROOM</p>
          <h2
            className="text-2xl font-semibold text-[var(--ink)] mt-2"
            style={{ fontFamily: "Roboto, sans-serif" }}
          >
            Set a time. Invite the room. Show up.
          </h2>
        </div>

        <form onSubmit={submit} className="px-6 py-5 space-y-5 max-h-[68vh] overflow-y-auto">
          <Field label="Room name">
            <input
              type="text" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Monday Morning Pipeline"
              className="input"
              data-testid="schedule-room-name"
            />
          </Field>

          <Field label="What is this room for? (optional)">
            <textarea
              value={description} onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="One sentence. Keeps everyone honest about what they're showing up to do."
              className="input resize-none"
              data-testid="schedule-room-description"
            />
          </Field>

          <Field label="Category">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { k: "cold_calling", l: "Outreach" },
                { k: "listing_prep", l: "Project Prep" },
                { k: "admin", l: "Admin" },
                { k: "heads_down", l: "Heads Down" },
                { k: "misc", l: "Misc" },
              ].map(({ k, l }) => (
                <button
                  key={k} type="button" onClick={() => setCategory(k)}
                  className={`py-2 px-3 rounded-xl border-2 text-xs font-semibold transition-colors ${
                     category === k ? "border-app-action bg-[var(--section-tint)] text-[var(--ink)]" : "border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action/60"
                  }`}
                  data-testid={`schedule-room-category-${k}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Repeats">
            <div className="grid grid-cols-3 gap-2">
              {["once", "daily", "weekly"].map((k) => (
                <button
                  key={k} type="button" onClick={() => setKind(k)}
                  className={`py-2.5 px-3 rounded-xl border-2 text-sm font-semibold capitalize transition-colors ${
                     kind === k ? "border-app-action bg-[var(--section-tint)] text-[var(--ink)]" : "border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action/60"
                  }`}
                  data-testid={`schedule-room-kind-${k}`}
                >
                  {k === "once" ? "Once" : k}
                </button>
              ))}
            </div>
          </Field>

          {kind === "weekly" && (
            <Field label="Which days">
              <div className="flex gap-1.5 flex-wrap">
                {DOW.map((d) => (
                  <button
                    key={d.v} type="button" onClick={() => toggleDay(d.v)}
                    className={`h-10 w-10 rounded-full border-2 text-sm font-semibold transition-colors ${
                      days.includes(d.v)
                        ? "border-app-action bg-app-action text-[var(--app-on-action)]"
                        : "border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action/60"
                    }`}
                    data-testid={`schedule-room-dow-${d.v}`}
                  >{d.label}</button>
                ))}
              </div>
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Start time">
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="input" data-testid="schedule-room-start-time" />
            </Field>
            <Field label="Length (min)">
              <select value={duration} onChange={(e) => setDuration(e.target.value)} className="input" data-testid="schedule-room-duration">
                <option value={60}>60</option>
                <option value={90}>90</option>
                <option value={120}>120</option>
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label={kind === "once" ? "Date" : "First date"}>
              <input type="date" value={firstDate} onChange={(e) => setFirstDate(e.target.value)} className="input" data-testid="schedule-room-first-date" />
            </Field>
            {kind !== "once" && (
              <Field label="Ends on (optional)">
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="input" data-testid="schedule-room-end-date" />
              </Field>
            )}
          </div>

          <Field label="Who can join">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button" onClick={() => setPrivacy("shareable")}
                className={`text-left p-3 rounded-xl border-2 transition-colors ${
                   privacy === "shareable" ? "border-app-action bg-[var(--section-tint)]" : "border-[var(--border-light)] hover:border-app-action/60"
                }`}
                data-testid="schedule-room-privacy-shareable"
              >
                <p className="text-sm font-semibold text-[var(--ink)]">Anyone with the link</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">First session free. Sign-up after.</p>
              </button>
              <button
                type="button" onClick={() => setPrivacy("private")}
                className={`text-left p-3 rounded-xl border-2 transition-colors ${
                   privacy === "private" ? "border-app-action bg-[var(--section-tint)]" : "border-[var(--border-light)] hover:border-app-action/60"
                }`}
                data-testid="schedule-room-privacy-private"
              >
                <p className="text-sm font-semibold text-[var(--ink)]">Private, invite by email</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">Only invitees can join.</p>
              </button>
            </div>
          </Field>

          <Field label="Invite someone by email (optional)">
              <textarea
                value={invitees} onChange={(e) => setInvitees(e.target.value)}
                rows={3}
                placeholder="alice@team.com, marcus@team.com"
                className="input resize-none"
                data-testid="schedule-room-invitees"
              />
              <p className="text-xs text-[var(--text-secondary)] mt-1">Comma or newline separated. We'll email a calendar invite and join link. Their calendar may ask them to accept it.</p>
          </Field>
        </form>

        <div className="px-6 py-4 border-t border-[var(--border-light)] bg-[var(--surface)] flex items-center justify-between gap-3">
          <button onClick={onClose} className="text-sm text-[var(--text-secondary)] hover:underline" data-testid="schedule-room-cancel">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy}
            className="rounded-full px-6 py-2.5 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors disabled:opacity-60"
            data-testid="schedule-room-submit"
          >
            {busy ? "Creating…" : "Create room"}
          </button>
        </div>
      <style>{`
        .input {
          width: 100%;
          padding: 10px 12px;
          font-size: 14px;
           border: 1px solid var(--border-light);
          border-radius: 10px;
           background: var(--surface);
           color: var(--ink);
          outline: none;
          transition: border-color 0.15s;
        }
        .input:focus { border-color: var(--app-action); }
      `}</style>
    </AccessibleDialog>
  );
};

const Field = ({ label, children }) => (
  <div>
    <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-app-action mb-2">{label}</label>
    {children}
  </div>
);

export default ScheduleRoomModal;
