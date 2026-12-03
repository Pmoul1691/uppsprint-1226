import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Users, HandHeart, Check, X, Zap } from "lucide-react";
import { toast } from "@/lib/toast";
import { useSprintSchedule, useDayStartTime } from "@/hooks/useSprintSchedule";
import { LUNCH_BREAK } from "@/utils/constants";
import { getSprintsPerDay } from "@/components/focus/sprintConstants";

/**
 * CoworkCalendar, the Schedule tab: personal schedule + public directory.
 *
 * The shared schedule runs a 90-minute cycle (75 focus / 15 break), so the
 * day is a grid of Sprints. Members schedule a Sprint, choose a shared room,
 * and can flag they're looking for a body-double partner.
 *
 * Layout (full page): [Today | Tomorrow | This Week | Next Week] tabs →
 * MY DAY (your booked sessions + one-click "Apply my Ultradian Day") →
 * OPEN PUBLIC SLOTS (with demand signals) → MY RHYTHM (editable defaults).
 *
 * Props:
 *   compact, render only the next few upcoming sessions (for embedding)
 *   setActiveTab, SPA tab switcher from AppShell
 */

const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const dateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const PREFERRED_ROOM_KEY = "ultradia-preferred-room";
const getPreferredRoom = () => {
  try { return localStorage.getItem(PREFERRED_ROOM_KEY) || "body-doubling"; } catch { return "body-doubling"; }
};

// Room category → methodology mapping (the categories stay general; the
// mapping explains how they line up with the six-sprint model).
const ROOM_SPRINT_HINT = {
  "body-doubling": "Someone working alongside you, any Sprint. That's the whole idea.",
  "deep-work": "Great for Sprint 2. Deep strategic thinking.",
  "creative": "Suits Sprint 2's creative block.",
  "admin": "Made for Sprint 4. Admin runs fine on tired attention.",
  "open-focus": "Any Sprint, any work.",
  "study-hall": "A shared room for focused study.",
};

// Body Doubling first (the differentiator), then the rest in catalogue order.
const orderRooms = (rooms) => {
  const list = [...(rooms || [])];
  list.sort((a, b) => (a.key === "body-doubling" ? -1 : b.key === "body-doubling" ? 1 : 0));
  return list;
};

const CoworkCalendar = ({ compact = false, setActiveTab }) => {
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const [day, setDay] = useState(() => new Date());
  const [rangeTab, setRangeTab] = useState("today"); // today | tomorrow | week | nextweek
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedSlot, setExpandedSlot] = useState(null); // slot start ISO being booked
  const [pickRoom, setPickRoom] = useState(getPreferredRoom);
  const [seekPartner, setSeekPartner] = useState(false);
  const [repeatWeekdays, setRepeatWeekdays] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyingDay, setApplyingDay] = useState(false);
  const [liveCounts, setLiveCounts] = useState({}); // room_key -> occupant count
  const [preferredRoom, setPreferredRoom] = useState(getPreferredRoom);
  const nowLineRef = useRef(null);

  const sprintSchedule = useSprintSchedule();
  const dayStart = useDayStartTime();

  const isToday = dateStr(day) === dateStr(new Date());
  // Sample at 00:01 of the SELECTED day (civil-day start), not noon.
  // Noon is already post-transition on a fall-back day (e.g. US Eastern Nov 2
  // 2025: transition at 2 AM, so noon is EST = -300), which makes tzOffset
  // equal tzOffsetEnd and the backend never extends the window.  00:01 AM is
  // pre-transition → EDT = -240 on that day, giving the correct -240/-300 pair.
  const tzOffset    = -new Date(day.getFullYear(), day.getMonth(), day.getDate(),     0, 1).getTimezoneOffset();
  // Offset one minute into the NEXT civil day.  Differs from tzOffset only on
  // DST fall-back days (25-hour civil day); the backend uses the difference to
  // extend the query window and include the otherwise-hidden shadow-hour slot.
  const tzOffsetEnd = -new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 0, 1).getTimezoneOffset();

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        date: dateStr(day),
        tz_offset: tzOffset,
        tz_offset_end: tzOffsetEnd,
      });
      const r = await fetch(
        `${API_URL}/api/cowork/schedule?${params}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (r.ok) setData(await r.json());
    } catch (e) {
      /* transient */
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, day, tzOffset, tzOffsetEnd]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Live occupancy per room category ("Body Doubling · 4 live").
  useEffect(() => {
    if (compact || !token) return;
    let alive = true;
    const fetchLive = async () => {
      try {
        const r = await fetch(`${API_URL}/api/live-rooms`, { headers: { Authorization: `Bearer ${token}` } });
        if (!r.ok) return;
        const d = await r.json();
        const counts = {};
        (d.rooms || []).forEach((room) => {
          counts[room.key] = (room.occupants || []).length;
        });
        if (alive) setLiveCounts(counts);
      } catch { /* transient */ }
    };
    fetchLive();
    const t = setInterval(fetchLive, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [API_URL, token, compact]);

  // Scroll the now-line into view on first load of today (full view only).
  useEffect(() => {
    if (!compact && isToday && nowLineRef.current) {
      nowLineRef.current.scrollIntoView({ block: "center", behavior: "auto" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.date]);

  const roomsByKey = useMemo(() => {
    const m = {};
    (data?.rooms || []).forEach((r) => { m[r.key] = r; });
    return m;
  }, [data]);

  const orderedRooms = useMemo(() => orderRooms(data?.rooms), [data]);

  const slots = useMemo(() => {
    let list = data?.slots || [];
    if (compact) {
      const now = Date.now();
      list = list.filter((s) => new Date(s.end).getTime() > now).slice(0, 3);
    }
    return list;
  }, [data, compact]);

  const savePreferredRoom = (key) => {
    setPreferredRoom(key);
    try { localStorage.setItem(PREFERRED_ROOM_KEY, key); } catch { /* private mode */ }
  };

  const book = async (slotStart, opts = {}) => {
    setSaving(true);
    try {
      const roomKey = opts.roomKey || pickRoom;
      const r = await fetch(`${API_URL}/api/cowork/schedule/book`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          slot_start: slotStart,
          room_key: roomKey,
          looking_for_partner: opts.silent ? false : seekPartner,
          repeat_weekdays: opts.silent ? false : (opts.repeatWeekdays ?? repeatWeekdays),
        }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || "Could not schedule this Sprint");
      }
      const d = await r.json().catch(() => ({}));
      if (!opts.silent) {
        toast.success(
             d.booked_count > 1
             ? `Scheduled. This Sprint plus ${d.booked_count - 1} more weekdays.`
             : "You're on the Sprint schedule"
        );
        if (d.calendar_status === "error") {
          toast.error("Your booking is saved, but the calendar invitation needs a retry.");
        } else {
          toast.success(d.calendar_status === "sent"
            ? "Your calendar invitation was already emailed."
            : "Calendar invitation queued. Check your email to accept or import it.");
        }
        setExpandedSlot(null);
        setSeekPartner(false);
        setRepeatWeekdays(false);
        await load();
      }
      return true;
    } catch (e) {
      if (!opts.silent) toast.error(e.message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (slotStart) => {
    setSaving(true);
    try {
      const r = await fetch(
        `${API_URL}/api/cowork/schedule/book?slot_start=${encodeURIComponent(slotStart)}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
      );
      if (!r.ok) throw new Error();
      const d = await r.json().catch(() => ({}));
      toast.success("Sprint removed from your schedule");
      if (d.calendar_status === "error") {
        toast.error("The calendar update couldn't be queued. Remove the event from your calendar if needed.");
      } else if (d.calendar_status !== "not_needed") {
        toast.success("A cancellation update is queued for your calendar.");
      }
      await load();
    } catch (e) {
      toast.error("Could not cancel. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const retryCalendar = async (slotStart) => {
    setSaving(true);
    try {
      const r = await fetch(`${API_URL}/api/cowork/schedule/book/calendar`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ slot_start: slotStart }),
      });
      if (!r.ok) throw new Error();
      const d = await r.json();
      toast.success(d.calendar_status === "sent"
        ? "Your calendar invitation was already emailed."
        : "Calendar invitation queued. Check your email to accept or import it.");
      await load();
    } catch {
      toast.error("Couldn't queue the calendar invitation. Your booking is still saved.");
    } finally {
      setSaving(false);
    }
  };

  // One-click "Apply my Ultradian Day": book the session nearest to each of
  // the user's personal sprint start times (future only), in their preferred
  // room. Uses real slots from the loaded day grid.
  const applyUltradianDay = async () => {
    if (!data?.slots?.length) return;
    setApplyingDay(true);
    try {
      const nowMs = Date.now();
      const sprintsPerDay = getSprintsPerDay ? getSprintsPerDay() : 6;
      const targets = sprintSchedule.slice(0, sprintsPerDay).map((s) => {
        const [h, m] = s.start.split(":").map(Number);
        const t = new Date(day);
        t.setHours(h, m, 0, 0);
        return t.getTime();
      });
      const chosen = new Set();
      targets.forEach((target) => {
        let best = null, bestDist = Infinity;
        data.slots.forEach((slot) => {
          const st = new Date(slot.start).getTime();
          const end = new Date(slot.end).getTime();
          if (end <= nowMs) return; // past
          const dist = Math.abs(st - target);
          if (dist < bestDist) { bestDist = dist; best = slot; }
        });
        if (best && bestDist <= 45 * 60 * 1000) chosen.add(best.start);
      });
      if (chosen.size === 0) {
         toast.error("No open Sprints remain today for your focus times");
        return;
      }
      let booked = 0;
      for (const s of chosen) {
        // eslint-disable-next-line no-await-in-loop
        if (await book(s, { silent: true, roomKey: preferredRoom })) booked += 1;
      }
       toast.success(`Your Ultradian Day is on the schedule. ${booked} Sprint${booked === 1 ? "" : "s"} scheduled.`);
      await load();
    } finally {
      setApplyingDay(false);
    }
  };

  const now = Date.now();

  const SlotRow = ({ slot, hero = false }) => {
    const start = new Date(slot.start).getTime();
    const end = new Date(slot.end).getTime();
    const isPast = end <= now;
    const isCurrent = start <= now && now < end;
    const expanded = expandedSlot === slot.start;
    const mine = slot.mine;

    return (
      <div
        className={`relative flex flex-wrap sm:flex-nowrap gap-3 rounded-xl border transition-colors ${
          hero && isCurrent
            ? "px-4 py-4 border-2 border-app-action/50 bg-app-action/[0.05] shadow-sm"
            : isCurrent
            ? "px-3 py-2.5 border-app-action/40 bg-app-action/[0.04]"
            : mine
            ? "px-3 py-2.5 border-app-action/60 bg-app-action/[0.07]"
            : "px-3 py-2.5 border-[var(--border-light)] bg-[var(--surface)]"
        } ${isPast ? "opacity-45" : ""}`}
        data-testid={`cowork-slot-${slot.start}`}
      >
        {/* time rail */}
        <div className={`${hero ? "w-24" : "w-20"} shrink-0 pt-0.5`}>
          <div className={`${hero ? "text-lg" : "text-sm"} font-semibold ${isCurrent ? "text-app-action" : "text-[var(--text-primary)]"}`}>
            {fmtTime(slot.start)}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] leading-tight">
             75 focus · 15 recovery<br />90-minute Sprint
          </div>
          {isCurrent && (
            <div className={`${hero ? "text-xs" : "text-[10px]"} font-bold uppercase tracking-wider text-app-action mt-0.5`}>Live now</div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          {/* attendees */}
          <div className="flex items-center gap-2 flex-wrap">
            {slot.attendees.length === 0 && !mine ? (
               <span className="text-sm text-[var(--text-light)]">Open Sprint</span>
            ) : (
              <div className="flex items-center -space-x-2">
                {slot.attendees.map((a) => (
                    <span key={a.user_id} className="relative inline-block" title={`${a.name}${a.looking_for_partner ? " · looking for a partner" : ""} · ${roomsByKey[a.room_key]?.name || "Shared room"}`}>
                    {a.picture ? (
                      <img src={a.picture} alt={a.name} className="w-8 h-8 rounded-full object-cover border-2 border-white" />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-[var(--section-tint)] border-2 border-[var(--surface)] flex items-center justify-center text-xs font-semibold text-[var(--text-secondary)]">
                        {(a.name || "?").charAt(0).toUpperCase()}
                      </span>
                    )}
                    {a.looking_for_partner && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--status-info)] border border-[var(--surface)] flex items-center justify-center" title="Looking for a body-double partner">
                        <HandHeart size={9} className="text-white" />
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
            {slot.partner_seekers > 0 && (
              <span className="text-[11px] font-medium text-[var(--text-primary)] bg-status-info/20 rounded-full px-2 py-0.5 flex items-center gap-1">
                <HandHeart size={11} /> {slot.partner_seekers} looking for a partner
              </span>
            )}
            {/* Demand signal: honest historical data only */}
            {!compact && slot.ran_last_week > 0 && slot.attendee_count === 0 && !mine && (
              <span className="text-[11px] text-[var(--text-secondary)]">
                {slot.ran_last_week} {slot.ran_last_week === 1 ? "person" : "people"} ran this slot last week
              </span>
            )}
          </div>

          {/* my status / expanded booking form */}
          {mine && !expanded && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]">
              <Check size={14} className="shrink-0 text-[var(--status-success)]" />
              <span>You're scheduled in <strong>{roomsByKey[mine.room_key]?.name || "a shared room"}</strong></span>
              {mine.partner ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] bg-status-info/15 border border-status-info/40 rounded-full pl-1 pr-2 py-0.5" data-testid="cowork-partner-match">
                  {mine.partner.picture ? (
                    <img src={mine.partner.picture} alt="" className="w-4 h-4 rounded-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <HandHeart size={12} />
                  )}
                  <span>paired with <strong>{mine.partner.name || "a member"}</strong></span>
                </span>
              ) : (
                mine.looking_for_partner && <span className="text-[var(--status-info)]">· seeking a partner</span>
              )}
            </div>
          )}
          {mine && !expanded && (
            <div className="mt-1 text-xs text-[var(--text-secondary)]">
              {mine.calendar_status === "sent" ? (
                <span>Calendar invitation emailed</span>
              ) : (
                <button
                  onClick={() => retryCalendar(slot.start)}
                  disabled={saving || isPast}
                  className="text-left underline text-app-action disabled:opacity-50"
                >
                  {mine.calendar_status === "pending"
                    ? "Calendar invitation queued · retry"
                    : mine.calendar_status === "retrying"
                      ? "Retry calendar invitation" : "Send calendar invitation"}
                </button>
              )}
            </div>
          )}
          {expanded && (
            <div className="mt-2 p-3 rounded-lg bg-[var(--section-tint)] border border-[var(--border-light)]">
              <div className="flex flex-wrap gap-1.5 mb-1.5">
                {orderedRooms.map((r) => (
                  <button
                    key={r.key}
                    onClick={() => setPickRoom(r.key)}
                    className={`text-xs px-2.5 py-1.5 rounded-full border font-medium transition-colors ${
                      pickRoom === r.key
                        ? "bg-app-action text-[var(--app-on-action)] border-app-action"
                        : "bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border-light)] hover:border-app-action"
                    }`}
                  >
                    {r.name}
                    {liveCounts[r.key] > 0 && <span className="opacity-80"> · {liveCounts[r.key]} live</span>}
                  </button>
                ))}
              </div>
              {ROOM_SPRINT_HINT[pickRoom] && (
                <p className="text-[11px] text-[var(--text-secondary)] mb-2.5">{ROOM_SPRINT_HINT[pickRoom]}</p>
              )}
              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)] mb-2 cursor-pointer">
                <input type="checkbox" checked={seekPartner} onChange={(e) => setSeekPartner(e.target.checked)} className="accent-[var(--status-info)]" />
                <HandHeart size={15} className="text-[var(--status-info)]" />
                I'm looking for a body-double partner
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--text-primary)] mb-2 cursor-pointer">
                <input type="checkbox" checked={repeatWeekdays} onChange={(e) => setRepeatWeekdays(e.target.checked)} className="accent-[var(--app-action)]" />
                Repeat weekdays: book this time for the next two weeks
              </label>
              <p className="text-[11px] text-[var(--text-secondary)] mb-3">
                 We'll email a calendar invitation with your Room join link. Accept or import it to block the time.
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mb-3">
                 You'll get an email reminder 15 minutes before. If you've turned on scheduled Sprint texts in Preferences, you'll get a text too.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => book(slot.start)}
                  disabled={saving}
                  className="text-sm font-semibold px-4 py-1.5 rounded-full bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-60"
                >
                   {mine ? "Save Sprint" : "Schedule Sprint"}
                </button>
                <button onClick={() => setExpandedSlot(null)} className="text-sm px-3 py-1.5 rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface)]">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* actions */}
        {!isPast && !expanded && (
          <div className="w-full sm:w-auto shrink-0 flex flex-wrap justify-end items-start gap-1.5 pt-0.5">
            {isCurrent && (
              <button
                onClick={async () => {
                  if (!mine) await book(slot.start, { silent: true, roomKey: preferredRoom });
                  if (setActiveTab) setActiveTab("Sprint Rooms");
                }}
                className={`font-semibold rounded-full bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover ${hero ? "text-sm px-5 py-2" : "text-xs px-3 py-1.5"}`}
              >
                Join now
              </button>
            )}
            {!mine ? (
              !isCurrent && (<>
                <button
                  onClick={() => { setExpandedSlot(slot.start); setPickRoom(preferredRoom); setSeekPartner(false); setRepeatWeekdays(false); }}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full border border-app-action text-app-action hover:bg-app-action/10"
                  data-testid={`book-slot-${slot.start}`}
                >
                   Schedule Sprint
                </button>
                <button
                  onClick={() => book(slot.start, { roomKey: preferredRoom, repeatWeekdays: true })}
                  disabled={saving}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full border border-[var(--border-light)] text-[var(--ink)] hover:bg-[var(--section-tint)] disabled:opacity-60"
                  data-testid={`repeat-slot-${slot.start}`}
                  title="Book this time every weekday for the next two weeks"
                >
                   Repeat weekdays
                </button>
              </>)
            ) : (
              <>
                <button
                  onClick={() => { setExpandedSlot(slot.start); setPickRoom(mine.room_key); setSeekPartner(mine.looking_for_partner); setRepeatWeekdays(false); }}
                  className="text-xs px-2.5 py-1.5 rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)]"
                >
                   Change details
                </button>
                <button onClick={() => cancel(slot.start)} disabled={saving} className="text-xs p-1.5 rounded-full text-[var(--text-light)] hover:text-app-action hover:bg-[var(--section-tint)]" title="Cancel booking">
                  <X size={14} />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  // Compact embed: next few sessions + link to full view
  if (compact) {
    return (
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border-light)] p-4" data-testid="cowork-calendar-compact">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Users size={16} className="text-app-action" />
            <h3 className="font-semibold text-[var(--text-primary)] text-sm">Upcoming Sprints</h3>
          </div>
         <button onClick={() => setActiveTab && setActiveTab("Schedule")} className="text-xs font-semibold text-app-action hover:underline">
             View Sprint schedule →
          </button>
        </div>
        {loading && !data ? (
          <div className="text-sm text-[var(--text-light)] py-4 text-center">Loading…</div>
        ) : (
          <div className="space-y-2">{slots.map((s) => <SlotRow key={s.start} slot={s} />)}</div>
        )}
      </div>
    );
  }

  // ---- full page ----

  const selectRange = (tab) => {
    setRangeTab(tab);
    const today = new Date();
    if (tab === "today") setDay(today);
    else if (tab === "tomorrow") setDay(new Date(today.getTime() + 86400000));
    else {
      // Monday of this week / next week.
      const monday = new Date(today);
      const dow = (today.getDay() + 6) % 7; // 0 = Monday
      monday.setDate(today.getDate() - dow + (tab === "nextweek" ? 7 : 0));
      // "This Week": land on today; "Next Week": land on Monday.
      setDay(tab === "week" ? today : monday);
    }
  };

  const weekDays = useMemo(() => {
    if (rangeTab !== "week" && rangeTab !== "nextweek") return null;
    const today = new Date();
    const monday = new Date(today);
    const dow = (today.getDay() + 6) % 7;
    monday.setDate(today.getDate() - dow + (rangeTab === "nextweek" ? 7 : 0));
    return Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86400000));
  }, [rangeTab]);

  const liveSlot = slots.find((s) => new Date(s.start).getTime() <= now && now < new Date(s.end).getTime());
  const mySlots = slots.filter((s) => s.mine && new Date(s.end).getTime() > now);
  const openSlots = slots.filter((s) => !s.mine && s !== liveSlot);

  const lunchLabel = `${LUNCH_BREAK.start}–${LUNCH_BREAK.end}`;

  return (
    <div className="min-h-screen px-4 sm:px-6 py-8" data-testid="cowork-calendar-page">
      <div className="max-w-3xl mx-auto">
        <div className="mb-5">
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">Schedule</h1>
          <p className="text-[var(--text-secondary)] mt-1">
             Your day on the shared clock. Every Sprint is 75 minutes of focus and a 15-minute
             recovery, 90 minutes total.
          </p>
        </div>

        {/* Range tabs */}
        <div className="flex items-center gap-1.5 mb-3 flex-wrap" data-testid="schedule-range-tabs">
          {[["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "This Week"], ["nextweek", "Next Week"]].map(([key, label]) => (
            <button
              key={key}
              onClick={() => selectRange(key)}
              className={`text-sm font-medium px-3.5 py-1.5 rounded-full border transition-colors ${
                rangeTab === key
                  ? "bg-app-action text-[var(--app-on-action)] border-app-action"
                  : "bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border-light)] hover:border-app-action"
              }`}
              data-testid={`schedule-tab-${key}`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Week day picker */}
        {weekDays && (
          <div className="flex items-center gap-1 mb-4 overflow-x-auto pb-1">
            {weekDays.map((d) => {
              const selected = dateStr(d) === dateStr(day);
              const past = dateStr(d) < dateStr(new Date());
              return (
                <button
                  key={dateStr(d)}
                  onClick={() => setDay(d)}
                  disabled={past}
                  className={`shrink-0 text-xs font-medium px-3 py-2 rounded-xl border transition-colors ${
                    selected
                      ? "bg-app-action/15 text-app-action border-app-action"
                      : past
                      ? "text-[var(--text-light)] border-[var(--border-light)] cursor-not-allowed"
                      : "text-[var(--text-primary)] border-[var(--border-light)] hover:border-app-action"
                  }`}
                >
                  {d.toLocaleDateString([], { weekday: "short" })}<br />
                  <span className="font-semibold">{d.getDate()}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mb-4 text-lg font-semibold text-[var(--text-primary)] sticky top-0 z-10 bg-[inherit] py-2">
          {day.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}
          {isToday && <span className="ml-2 text-xs font-bold uppercase tracking-wider text-app-action">Today</span>}
        </div>

        {loading && !data ? (
          <div className="text-center text-[var(--text-light)] py-16">Loading the day…</div>
        ) : (
          <>
            {/* LIVE slot, maximum weight, top of page */}
            {liveSlot && (
              <div className="mb-5">
                <SlotRow slot={liveSlot} hero />
              </div>
            )}

            {/* MY DAY */}
            <div className="mb-6" data-testid="schedule-my-day">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">My Day</h2>
                <button
                  onClick={applyUltradianDay}
                  disabled={applyingDay || !isToday && dateStr(day) < dateStr(new Date())}
                  className="text-xs font-semibold px-3 py-1.5 rounded-full bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-50"
                  data-testid="apply-ultradian-day-btn"
                >
                   {applyingDay ? "Scheduling…" : "+ Schedule my Ultradian Day (6 Sprints)"}
                </button>
              </div>
              {mySlots.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)] border border-dashed border-[var(--border-light)] rounded-xl px-4 py-4">
                   Nothing scheduled yet. Schedule a Sprint below, or schedule your whole Ultradian Day in
                  one click. Lunch stays yours: {lunchLabel}.
                </p>
              ) : (
                <div className="space-y-2">
                  {mySlots.map((s) => <SlotRow key={s.start} slot={s} />)}
                </div>
              )}
            </div>

            {/* OPEN PUBLIC SLOTS */}
            <div className="mb-6" data-testid="schedule-open-slots">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2">Open Public Slots</h2>
              <div className="space-y-2">
                {openSlots.map((s) => {
                  const startMs = new Date(s.start).getTime();
                  const showNowLine = isToday && startMs > now && !liveSlot &&
                    !openSlots.some((o) => new Date(o.start).getTime() > now && new Date(o.start).getTime() < startMs);
                  return (
                    <React.Fragment key={s.start}>
                      {showNowLine && (
                        <div className="flex items-center gap-2" aria-hidden="true" ref={nowLineRef}>
                          <span className="text-[10px] font-bold text-app-action">{fmtTime(new Date(now).toISOString())}</span>
                          <div className="flex-1 h-px bg-app-action" />
                        </div>
                      )}
                      <SlotRow slot={s} />
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* MY RHYTHM */}
            <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="schedule-my-rhythm">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-3">My Rhythm</h2>
              <div className="grid sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="text-[var(--text-secondary)] text-xs mb-1">Day starts</p>
                  <p className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Zap size={14} className="text-app-action" /> {dayStart}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    Sprints 1, 2, 4 run 75 min focus; 3, 5, 6 run 45. Lunch {lunchLabel}.
                  </p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)] text-xs mb-1">Preferred room</p>
                  <select
                    value={preferredRoom}
                    onChange={(e) => savePreferredRoom(e.target.value)}
                    className="w-full border border-[var(--border-light)] rounded-lg px-2 py-1.5 text-sm bg-[var(--surface)]"
                    data-testid="preferred-room-select"
                  >
                    {orderedRooms.map((r) => (
                      <option key={r.key} value={r.key}>{r.name}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">{ROOM_SPRINT_HINT[preferredRoom]}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)] text-xs mb-1">Defaults</p>
                  <button
                    onClick={() => window.dispatchEvent(new CustomEvent("ultradia:open-sprint-settings"))}
                    className="text-sm font-medium text-app-action underline underline-offset-2 hover:opacity-80"
                  >
                    Edit start time & day shape →
                  </button>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">Opens Sprint Settings.</p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CoworkCalendar;
