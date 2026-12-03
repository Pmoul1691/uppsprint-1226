import React, { useEffect, useState, useCallback, useRef } from "react";
import CollapsibleMemberCard, { MemberCardTitle } from '../community/CollapsibleMemberCard';
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSprintRoom } from "../../contexts/SprintRoomContext";

/**
 * LiveRoomsSection, the always-on, global "Live rooms" anyone can drop into at
 * any time. Each room holds up to 25 people and auto-spawns an overflow room
 * when it fills. Rendered at the top of the Sprint Rooms (Live) view.
 *
 * Clicking "Join" opens the global SprintRoomProvider's commitments popup
 * (openLiveRoom) where the user states up to 3 commitments before entering.
 */
const API_URL = process.env.REACT_APP_BACKEND_URL;

const THEME = {
  focus: { dot: "var(--status-error)", ring: "ring-status-error/20" },
  body: { dot: "var(--status-warning)", ring: "ring-status-warning/20" },
  deep: { dot: "var(--app-action)", ring: "ring-app-action/20" },
  creative: { dot: "var(--app-action)", ring: "ring-app-action/20" },
  admin: { dot: "var(--text-secondary)", ring: "ring-[var(--border-light)]" },
  study: { dot: "var(--status-success)", ring: "ring-status-success/20" },
};

// A one-line expectation for each Room, so nobody walks in blind.
const VIBE = {
  quiet: {
    label: "Quiet",
    hint: "Cameras optional. No talking during focus.",
    cls: "bg-[#F2F2F6] text-[var(--text-secondary)]",
  },
  chatty: {
    label: "Chatty",
    hint: "Heads down during focus. Chat during breaks.",
    cls: "bg-[#FFF4E5] text-[#8A5A00]",
  },
};

const LiveRoomsSection = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { openLiveRoom, openRoom } = useSprintRoom();
  const [rooms, setRooms] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [roomPass, setRoomPass] = useState(null);
  const autoOpenedRef = useRef(false);

  const load = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const token = localStorage.getItem("ultradia-token");
      if (!token) return;
      const r = await fetch(`${API_URL}/api/live-rooms`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const j = await r.json();
      setRooms(j.rooms || []);
    } catch { /* fail silent */ }
    finally { setLoaded(true); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  // Free plan: one community Sprint or live Room per week (renews Monday).
  useEffect(() => {
    const token = localStorage.getItem("ultradia-token");
    if (!token) return;
    fetch(`${API_URL}/api/room-pass`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) setRoomPass(j); })
      .catch(() => { /* fail silent */ });
  }, []);

  // Deep-link auto-open: a shared room invite drops the recipient straight into
  // the room's commitments popup. Fires at most once, then strips the param so a
  // refresh/back doesn't re-trigger it.
  //   • Live rooms, /coworking?room=<key>: waits for the authenticated live-rooms
  //     list, then opens the matching unlocked room. A locked (students-only) or
  //     unknown key just falls through to the normal room cards below.
  //   • Sprint rooms, /coworking?sprint=<slot> (1-6): opens that team sprint slot
  //     (resolves to the recipient's own team room for the slot today; a closed
  //     slot window degrades to the instant-room fallback). No list needed.
  useEffect(() => {
    if (autoOpenedRef.current) return;
    const wantSprint = searchParams.get("sprint");
    const wantKey = searchParams.get("room");
    if (!wantSprint && !wantKey) return;

    // Strip BOTH deep-link params whenever we act, so a manually-crafted URL
    // carrying both can't leave a stale one behind to re-fire on a later remount.
    const clearDeepLinkParams = () => {
      const next = new URLSearchParams(searchParams);
      next.delete("sprint");
      next.delete("room");
      setSearchParams(next, { replace: true });
    };

    if (wantSprint) {
      autoOpenedRef.current = true;
      clearDeepLinkParams();
      const slot = Number(wantSprint);
      if (Number.isInteger(slot) && slot >= 1 && slot <= 6) openRoom(slot);
      return;
    }

    // Live-room deep-link: wait until the authenticated list is in before matching.
    if (!loaded || rooms.length === 0) return;
    autoOpenedRef.current = true;
    clearDeepLinkParams();
    const match = rooms.find((r) => r.key === wantKey);
    if (match && !match.locked) openLiveRoom(match);
  }, [loaded, rooms, searchParams, setSearchParams, openLiveRoom, openRoom]);

  if (!loaded && rooms.length === 0) return null;
  // Preserve the existing order/content, but give the section after the
  // restricted Room headings its own control instead of hiding only its label.
  const privateStart = rooms.findIndex((room, index) => index > 0 && !room.cohort_only && rooms[index - 1]?.cohort_only);
  const nextRestricted = rooms.findIndex((room, index) => index > privateStart && room.cohort_only);
  const privateEnd = nextRestricted > privateStart ? nextRestricted : rooms.length;
  const roomSections = privateStart >= 0
    ? [...rooms.slice(0, privateStart).map(room => ({ rooms: [room] })),
      { private: true, rooms: rooms.slice(privateStart, privateEnd) },
      ...rooms.slice(privateEnd).map(room => ({ rooms: [room] }))]
    : rooms.map(room => ({ rooms: [room] }));

  return (
    <section
      id="live-rooms"
      aria-labelledby="live-rooms-h"
      className="mb-10 rounded-[28px] border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-9"
      data-testid="live-rooms-section"
    >
      <p className="m-0 mb-3 inline-flex items-center gap-2 font-sans text-xs font-bold tracking-[0.12em] uppercase text-app-action">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-app-action motion-safe:animate-pulse" />
        Live now · Always on
      </p>
      <h2
        id="live-rooms-h"
        className="m-0 font-heading font-semibold text-[var(--ink)] leading-[1.06] tracking-[-0.03em]"
        style={{ fontSize: "clamp(1.75rem, 3.5vw, 2.25rem)" }}
      >
        <span className="text-[#8A8A99]">Drop in any time.</span> No waiting.
      </h2>
      <p className="mt-3.5 mb-6 font-sans text-base leading-relaxed text-[var(--text-secondary)] max-w-2xl">
        Open sprint rooms that run all day. Up to 25 people each, when one fills, the next opens automatically.
        Your camera starts off and your mic starts muted.
      </p>

      {roomPass && roomPass.pro === false && (
        <p
          className="-mt-2 mb-5 font-sans text-sm text-[var(--text-secondary)]"
          data-testid="live-rooms-room-pass"
        >
          {roomPass.available
            ? "Free plan: you have 1 free Room Sprint this week."
            : roomPass.reentry_until
              ? "You can rejoin the Room you picked this week for a few more hours. Your next free Room Sprint renews Monday."
              : "Your free Room Sprint this week is used. It renews Monday."}
        </p>
      )}

      <div className="flex flex-col gap-2.5">
        {roomSections.map((section) => <CollapsibleMemberCard key={section.private ? 'private-rooms' : section.rooms[0].key}
          cardKey={section.private ? 'group:private-rooms' : `group:live-${section.rooms[0].key}`}
          title={section.private ? 'Private Rooms' : section.rooms[0].cohort_only && section.rooms[0].theme === 'oneday' ? 'Your OneDay MBA Rooms' : section.rooms[0].name}
          activeCount={section.rooms.reduce((sum, room) => sum + Number(room.occupancy || 0), 0)}>
        {section.rooms.map((room) => {
          const index = rooms.indexOf(room);
          const theme = THEME[room.theme] || THEME.focus;
          const live = room.occupancy > 0;
          const locked = !!room.locked;
          return (
            <React.Fragment key={room.key}>
              {room.cohort_only && (
                <div className="mt-2" data-testid="live-rooms-oneday-heading">
                  <p className="font-sans text-xs font-semibold tracking-[0.12em] uppercase text-app-action">
                    <MemberCardTitle>{room.theme === 'oneday' ? 'Your OneDay MBA rooms' : room.name}</MemberCardTitle>
                  </p>
                  <p className="mt-1 font-sans text-sm text-[var(--text-muted)]">
                    {room.theme === 'oneday' ? 'Private rooms shared only with eligible OneDay members.' : 'A private Room for members.'}
                  </p>
                </div>
              )}
              {index > 0 && !room.cohort_only && rooms[index - 1]?.cohort_only && (
                <div className="mt-4">
                  <p className="font-sans text-xs font-semibold tracking-[0.12em] uppercase text-app-action">
                    <MemberCardTitle>Private rooms</MemberCardTitle>
                  </p>
                </div>
              )}
            <div
              className={`rounded-2xl border border-[#ECECF1] bg-[var(--surface)] px-4 py-3.5 pr-14 flex flex-wrap items-center gap-x-3.5 gap-y-3 ${live && !locked ? `ring-1 ${theme.ring}` : ""}`}
              data-testid={`live-room-card-${room.key}`}
            >
              <div className="flex-[1_1_260px] min-w-0">
                <h3 className="m-0 flex flex-wrap items-center gap-2 font-sans text-[15px] font-semibold text-[var(--ink)]">
                  {section.private ? room.name : <MemberCardTitle className="pr-10">{room.name}</MemberCardTitle>}
                  {VIBE[room.vibe] && (
                    <span
                      title={room.vibe_description || VIBE[room.vibe].hint}
                      aria-label={`${VIBE[room.vibe].label} room: ${room.vibe_description || VIBE[room.vibe].hint}`}
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-[0.04em] uppercase font-sans ${VIBE[room.vibe].cls}`}
                      data-testid={`live-room-vibe-${room.key}`}
                    >
                      {VIBE[room.vibe].label}
                    </span>
                  )}
                  {room.students_only && (
                    <span className="inline-flex items-center rounded-full bg-[#EAF5EE] text-[#2F7A4A] px-2 py-0.5 text-[11px] font-semibold tracking-[0.04em] uppercase font-sans" data-testid={`live-room-students-badge-${room.key}`}>
                      Students only
                    </span>
                  )}
                </h3>
                <p className="m-0 font-sans text-[13px] leading-relaxed text-[var(--text-muted)]">{room.description}</p>
                {VIBE[room.vibe] && (
                  <p className="m-0 mt-0.5 font-sans text-xs text-[var(--text-secondary)]" data-testid={`live-room-vibe-hint-${room.key}`}>
                    {room.vibe_description || VIBE[room.vibe].hint}
                  </p>
                )}

                {((room.occupants?.length || 0) > 0 || (room.scheduled?.length || 0) > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid={`live-room-faces-${room.key}`}>
                    {(room.occupants?.length || 0) > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center -space-x-2">
                          {room.occupants.map((p, i) => (
                            <FaceAvatar key={`o-${i}`} name={p.name} picture={p.picture} ring="ring-[#2F7A4A]/40" />
                          ))}
                        </div>
                        <span className="font-sans text-xs text-[#2F7A4A] font-semibold">here now</span>
                      </div>
                    )}
                    {(room.scheduled?.length || 0) > 0 && (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center -space-x-2">
                          {room.scheduled.map((p, i) => (
                            <FaceAvatar key={`s-${i}`} name={p.name} picture={p.picture} ring="ring-[var(--border-light)]" dim />
                          ))}
                        </div>
                        <span className="font-sans text-xs text-[var(--text-secondary)] font-semibold">booked this Sprint</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-1.5 flex items-center gap-2 font-sans text-xs text-[var(--text-muted)]" data-testid={`live-room-occupancy-${room.key}`}>
                  <span aria-hidden="true" className={`h-2 w-2 rounded-full ${live ? "motion-safe:animate-pulse" : ""}`} style={{ background: live ? theme.dot : "var(--border-light)" }} />
                  {live
                    ? `${room.occupancy} ${room.occupancy === 1 ? "person" : "people"} here now`
                    : "Open now. Drop in any time."}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-sans text-xs font-semibold bg-[#EAF5EE] text-[#2F7A4A]">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#2F7A4A] shrink-0" />
                  Always open
                </span>
                {locked ? (
                  <button
                    onClick={() => navigate("/verify-student")}
                    data-testid={`live-room-verify-${room.key}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#DCDCE4] bg-[var(--surface)] text-[var(--ink)] px-4 py-2 font-sans text-sm font-semibold hover:bg-[#F6F6F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2"
                  >
                    <span aria-hidden>🔒</span> Verify to unlock
                  </button>
                ) : (
                  <button
                    onClick={() => openLiveRoom(room, { enterNow: true })}
                    data-testid={`live-room-join-${room.key}`}
                    className="inline-flex items-center rounded-full bg-[var(--ink)] text-white px-4 py-2 font-sans text-sm font-semibold hover:bg-[#2A2A36] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2"
                  >
                    Join
                  </button>
                )}
              </div>
            </div>
            </React.Fragment>
          );
        })}
        </CollapsibleMemberCard>)}
      </div>
    </section>
  );
};

// Small circular face, same avatar language as the Schedule tab's attendee
// stacks (CoworkCalendar.jsx): photo if we have one, initial bubble otherwise.
const FaceAvatar = ({ name, picture, ring = "", dim = false }) => {
  const cls = `w-7 h-7 rounded-full border-2 border-[var(--surface)] ring-1 ${ring} ${dim ? "opacity-80" : ""}`;
  if (picture) {
    return (
      <img
        src={picture}
        alt={name || ""}
        title={name || ""}
        referrerPolicy="no-referrer"
        className={`${cls} object-cover`}
      />
    );
  }
  return (
    <span
      title={name || ""}
      className={`${cls} bg-[#F2F2F6] flex items-center justify-center text-[10px] font-semibold text-[var(--text-secondary)]`}
    >
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );
};

export default LiveRoomsSection;
