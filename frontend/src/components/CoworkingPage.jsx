import React, { useEffect, useState, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import { Lock, Coffee, Sparkles, Users, Copy, DoorOpen, Clock, Flame, Target, Dumbbell } from "lucide-react";
import { WorkspaceRoomRow, WorkspaceRoomSection } from "@/components/shared/WorkspaceRooms";

import SprintSyncWidget from "./SprintSyncWidget";
import { SprintRecapInline } from "./SprintRecapModal";
import CreateRoomNowButton from "./CreateRoomNowButton";
import CoworkRoomMockup from "./ultradia/CoworkRoomMockup";
import LiveCounter from "./LiveCounter";
import PresencePanel from "./coworking/PresencePanel";
import LiveRoomsSection from "./coworking/LiveRoomsSection";
import CoworkCalendar from "./cowork/CoworkCalendar";
import CoworkHistorySection from "./coworking/CoworkHistorySection";
import { computeRollingPhase, CYCLE_MS } from "../lib/rollingCycle";
import { MemberCircleBoards } from './community/CircleLayer';
import CollapsibleMemberCard, { MemberCardTitle } from './community/CollapsibleMemberCard';
import FultonGraceRooms from "./FultonGraceRooms";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

/**
 * CoworkingPage, the unified surface for live + async coworking.
 *
 * Visual hierarchy from top to bottom:
 *   1. Live now, what is happening RIGHT NOW (active rooms)
 *   2. Today, propose a sprint + see who else is sprinting today
 *   3. Recent, the team's just-completed work, with tap-to-react
 *
 * Brand: app-warm, Mist surfaces in light mode, #202124 in dark,
 * Coral (--app-action) accents, crimson (--status-error) reserved
 * for section eyebrows and "live now" energy. No blue. No em-dashes in copy.
 */

const SPRINT_LABELS = {
  1: "Morning Focus",
  2: "Afternoon Push",
  3: "Evening Wrap",
};

/* Light design tokens for this page. White surfaces, hairline borders, one
 * red primary action per screen; secondary actions are black or outlined.
 * Dark-mode branches keep the existing #202124 treatment. */
const HAIRLINE = "border-[var(--border-light)]";
const ROW_DIVIDER = "divide-y divide-[#F2F2F6]";
const ghostBtn = (isDarkMode) =>
  isDarkMode
    ? "border border-neutral-800 text-white hover:bg-neutral-900"
    : "border border-[#DCDCE4] bg-[var(--surface)] text-[var(--ink)] hover:bg-[#F6F6F9]";
const blackBtn = (isDarkMode) =>
  isDarkMode
    ? "bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover"
    : "bg-[var(--ink)] text-white hover:bg-[#2A2A36]";
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2";

// `embedded` (one-screen Today, ?panel=rooms): the same Rooms list inside a
// Today panel. No page chrome, and Circles stay on Today's Circle strip.
const CoworkingPage = ({ isDarkMode, user, setActiveTab, embedded = false }) => {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [fgAccess, setFgAccess] = useState(null);
  const [fgAccessLoaded, setFgAccessLoaded] = useState(false);
  const [fgAccessError, setFgAccessError] = useState("");
  const [fgAccessRetry, setFgAccessRetry] = useState(0);
  const dedicatedFg = isFultonGraceHost();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!token) { if (active) setFgAccessLoaded(true); return; }
      try {
        const response = await fetch(`${API_URL || ""}/api/fulton-grace/rooms`, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) throw new Error("Fulton Grace room access is unavailable.");
        const data = await response.json();
        if (active) { setFgAccess(data); setFgAccessError(""); }
      } catch (_) {
        if (active) { setFgAccess(null); setFgAccessError("Fulton Grace room access could not be checked."); }
      } finally {
        if (active) setFgAccessLoaded(true);
      }
    };
    check();
    const id = window.setInterval(check, 30000);
    window.addEventListener("focus", check);
    return () => { active = false; window.clearInterval(id); window.removeEventListener("focus", check); };
  }, [API_URL, token, fgAccessRetry]);

  const load = useCallback(async () => {
    if (!fgAccessLoaded || fgAccessError || dedicatedFg || fgAccess?.restricted) {
      setLoading(false);
      return;
    }
    if (!token) return;
    try {
      const r = await fetch(`${API_URL}/api/coworking/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const j = await r.json();
      setOverview(j);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, fgAccessLoaded, fgAccessError, dedicatedFg, fgAccess?.restricted]);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [load]);

  const bg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textMuted = isDarkMode ? "text-neutral-400" : "text-[var(--text-muted)]";
  const border = isDarkMode ? "border-neutral-800" : HAIRLINE;
  useEffect(() => {
    if (hash === '#your-circles') {
      const frame = requestAnimationFrame(() => document.getElementById('your-circles')?.scrollIntoView({ block: 'start' }));
      return () => cancelAnimationFrame(frame);
    }
  }, [hash]);
  if (!fgAccessLoaded) {
    if (embedded) return <div className="h-32 rounded-2xl bg-[var(--section-tint)]" data-testid="rooms-access-loading" />;
    return <div className={`min-h-screen ${bg} px-4 pt-10`} data-testid="rooms-access-loading"><div className="mx-auto max-w-6xl space-y-4"><div className="h-12 w-48 rounded bg-[var(--section-tint)]" /><div className="h-32 rounded-2xl bg-[var(--section-tint)]" /></div></div>;
  }
  if (fgAccessError) {
    return <div className={`min-h-screen ${bg} px-4 pt-10`}><div role="alert" className="mx-auto max-w-3xl rounded-xl border border-[var(--border-light)] p-5"><p>{fgAccessError}</p><button type="button" onClick={() => setFgAccessRetry(value => value + 1)} className="mt-3 underline">Try again</button></div></div>;
  }
  if (dedicatedFg || fgAccess?.restricted) {
    if (embedded) return <div data-testid="coworking-page-embedded"><FultonGraceRooms forceRestricted user={user} /></div>;
    return <div className={`min-h-screen ${bg}`} data-testid="coworking-page">
      <div className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6 sm:pt-11">
        <h1 className={`mb-8 font-heading text-[2.25rem] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-5xl ${textPrimary}`}>Rooms</h1>
        <FultonGraceRooms forceRestricted user={user} />
      </div>
    </div>;
  }
  return (
    <div className={embedded ? 'min-w-0' : `min-h-screen ${bg}`} data-testid={embedded ? 'coworking-page-embedded' : 'coworking-page'}>
      <div className={embedded ? 'min-w-0' : 'max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-11 pb-20'}>
        {embedded && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className={`text-sm ${textMuted}`}>Your Rooms, open and scheduled.</p>
            <CreateRoomNowButton variant="primary" className="!py-2.5 !shadow-none shrink-0" />
          </div>
        )}
        {/* Header and Start action */}
        {!embedded && <div className="mb-10 sm:mb-12 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="mb-3 text-sm font-semibold text-app-action">Rooms</p>
            <h1
              className={`font-heading font-semibold ${textPrimary} text-[2.25rem] sm:text-5xl leading-[1.04] tracking-[-0.035em]`}
            >
              <span className={isDarkMode ? "text-neutral-500" : "text-[#8A8A99]"}>Rooms for</span> shared focus.
            </h1>
          </div>
          <CreateRoomNowButton variant="primary" className="!py-2.5 !shadow-none shrink-0" />
        </div>}

        {user?.oneday_cohort_member === true && (
          <CollapsibleMemberCard cardKey="group:oneday-founders" title="OneDay Founders" className="mb-8">
          <section className={`mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border ${border} ${bg} px-4 py-3.5`} data-testid="oneday-member-room">
            <div className="min-w-0">
              <p className={`pr-10 text-[15px] font-semibold ${textPrimary}`}><MemberCardTitle>OneDay Founders</MemberCardTitle></p>
              <p className={`text-[13px] ${textMuted}`}>A private room for eligible OneDay members.</p>
            </div>
            <div className="flex items-center gap-3">
              <StatusPill isDarkMode={isDarkMode}>Open</StatusPill>
              <button type="button" onClick={() => navigate('/coworking?room=oneday-lounge')} className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${blackBtn(isDarkMode)} ${FOCUS_RING}`} data-testid="button-join-oneday-room">
                Join room
              </button>
            </div>
          </section>
          </CollapsibleMemberCard>
        )}

        {!embedded && (
        <section id="your-circles" className="mb-10 scroll-mt-24" aria-labelledby="your-circles-title" data-testid="rooms-circles">
          <h2 id="your-circles-title" className={`mb-2 font-heading text-2xl font-semibold ${textPrimary}`}>Your Circles</h2>
          <p className={`mb-5 text-sm ${textMuted}`}>Rooms are where you sprint live. Circles are your people.</p>
          <MemberCircleBoards />
        </section>
        )}
        {fgAccess?.restricted ? <FultonGraceRooms forceRestricted user={user} /> : <RoomsDirectory
          isDarkMode={isDarkMode}
          user={user}
          overview={overview}
          loading={loading}
          onReload={load}
          setActiveTab={setActiveTab}
        />}
        {fgAccessError && !fgAccess?.restricted && <p role="alert" className="mt-8 rounded-xl border border-[var(--status-error)]/40 p-3 text-sm text-[var(--status-error)]">{fgAccessError} <button type="button" onClick={() => setFgAccessRetry((value) => value + 1)} className="ml-2 font-semibold underline underline-offset-2">Try again</button></p>}
        {!fgAccess?.restricted && fgAccess?.is_member && <FultonGraceRooms user={user} className="mt-12 border-t border-[var(--border-light)] pt-8" />}
      </div>
    </div>
  );
};

/* ---------------------------------------------------------------------- */
/* RoomsDirectory, the real directory: YOUR ROOMS, LIVE NOW, STARTING     */
/* SOON, PAST ROOMS. Marketing hero collapses to the empty state only.     */
/* ---------------------------------------------------------------------- */
const RoomsDirectory = ({ isDarkMode, user, overview, loading, onReload, setActiveTab }) => {
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const [myRooms, setMyRooms] = useState([]);
  const [myRoomsLoaded, setMyRoomsLoaded] = useState(false);

  const loadMyRooms = useCallback(async () => {
    if (!token) { setMyRoomsLoaded(true); return; }
    try {
      const r = await fetch(`${API_URL}/api/scheduled-rooms`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const j = await r.json();
      const all = j.scheduled_rooms || [];
      // Stale instant rooms (created >24h ago, nothing upcoming) belong in
      // PAST ROOMS (served by /history), keep them out of YOUR ROOMS.
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const fresh = all.filter((room) => {
        if (!room.instant) return true;
        const created = Date.parse(room.created_at || "");
        if (Number.isNaN(created) || created >= cutoff) return true;
        const next = (room.next_occurrences || [])[0];
        return next ? Date.parse(next) > Date.now() : false;
      });
      setMyRooms(fresh);
    } catch { /* silent */ }
    finally { setMyRoomsLoaded(true); }
  }, [API_URL, token]);

  useEffect(() => {
    loadMyRooms();
    const id = setInterval(loadMyRooms, 60_000);
    return () => clearInterval(id);
  }, [loadMyRooms]);

  const liveTeamRooms = overview?.live_rooms || [];
  const hasYourRooms = myRooms.length > 0;

  // Nothing scheduled, nothing live for the member: show the marketing
  // empty state (honest, only appears when the directory is truly empty).
  const nothingToShow = myRoomsLoaded && !hasYourRooms && liveTeamRooms.length === 0;

  if (nothingToShow) {
    return (
      <div className="space-y-4">
        <CoworkingHero
          isDarkMode={isDarkMode}
          heading="Sprint with other members."
          sub="Choose one Commitment, focus alongside other members, and recover together at the end of the Sprint."
          primaryCta={<CreateRoomNowButton variant="primary" />}
          secondaryCta={null}
        />
        <HowSprintRoomWorks isDarkMode={isDarkMode} />
        {/* Public live rooms you can still drop into even with nothing of your own. */}
        <LiveRoomsSection />
        {/* 2-click rule: schedule or repeat an upcoming Sprint right from Rooms. */}
        <CoworkCalendar compact setActiveTab={setActiveTab} />
      </div>
    );
  }

  return (
    <div className="space-y-12">
      {/* YOUR ROOMS, the member's live + upcoming scheduled rooms. */}
      <YourRoomsSection
        rooms={myRooms}
        loaded={myRoomsLoaded}
        isDarkMode={isDarkMode}
      />

      {/* LIVE NOW, public rooms anyone can join right now. */}
      {/* LiveRoomsSection carries its own "Live now · Always on" eyebrow. */}
      <section data-testid="rooms-live-now">
        <LiveRoomsSection />
      </section>

      {/* 2-click rule: schedule or repeat an upcoming Sprint right from Rooms. */}
      <CoworkCalendar compact setActiveTab={setActiveTab} />

      {/* STARTING SOON, next occurrences within 24h + global rolling sprint. */}
      <StartingSoonSection rooms={myRooms} isDarkMode={isDarkMode} />

      {/* Team presence, demoted below the directory. */}
      <div className="space-y-10">
        <PresencePanel isDarkMode={isDarkMode} />
        <LiveNowSection overview={overview} loading={loading} isDarkMode={isDarkMode} setActiveTab={setActiveTab} />
        <TodaySection overview={overview} isDarkMode={isDarkMode} />
        <RecentSection overview={overview} onReact={onReload} isDarkMode={isDarkMode} myUserId={user?.user_id} />
        <CoworkHistorySection isDarkMode={isDarkMode} />
      </div>

      {/* PAST ROOMS, collapsed, hidden if the history endpoint 404s. */}
      <PastRoomsSection isDarkMode={isDarkMode} />
    </div>
  );
};

/* --- join_url → in-app path helper --- */
const joinPathFromUrl = (room) => {
  if (room?.organization_id) return `/join/${room.id}`;
  if (room?.join_url) {
    try {
      const u = new URL(room.join_url);
      return `${u.pathname}${u.search}`;
    } catch {
      // Already a relative path, or malformed. Fall through.
      if (typeof room.join_url === "string" && room.join_url.startsWith("/")) return room.join_url;
    }
  }
  return `/join/${room.id}${room.share_token ? `?t=${room.share_token}` : ""}`;
};

// 2-click rule: Room cards join a live room directly (RoomJoinPage ?enter=1).
const withEnterNow = (path) => `${path}${path.includes("?") ? "&" : "?"}enter=1`;

const fmtRoomTime = (iso) => {
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    });
  } catch { return iso; }
};

/* ---------------------------------------------------------------------- */
/* YOUR ROOMS                                                              */
/* ---------------------------------------------------------------------- */
export const YourRoomsSection = ({ rooms, loaded, isDarkMode }) => {
  const navigate = useNavigate();
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textMuted = isDarkMode ? "text-neutral-400" : "text-[var(--text-muted)]";
  const rowDivider = isDarkMode ? "divide-y divide-neutral-800" : ROW_DIVIDER;
  const personalRooms = rooms.filter((room) => !room.organization_id);
  const organizations = [...rooms.reduce((groups, room) => {
    if (!room.organization_id) return groups;
    const id = String(room.organization_id);
    const group = groups.get(id) || { id, name: room.organization_name || "Organization rooms", rooms: [] };
    group.rooms.push(room);
    groups.set(id, group);
    return groups;
  }, new Map()).values()];

  if (!loaded) {
    return (
      <section data-testid="rooms-your-rooms" aria-labelledby="rooms-your-sprints-h">
        <WorkspaceRoomSection title="Your Sprints" headingId="rooms-your-sprints-h" className="min-w-0" headerClassName="pb-3 border-b border-[var(--border-light)]" titleClassName={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary}`}>
          <div className={`mt-4 h-16 rounded-2xl ${isDarkMode ? "bg-neutral-900" : "bg-[#F6F6F9]"}`} />
        </WorkspaceRoomSection>
      </section>
    );
  }

  if (rooms.length === 0) {
    return (
      <section data-testid="rooms-your-rooms" aria-labelledby="rooms-your-sprints-h">
        <WorkspaceRoomSection title="Your Sprints" headingId="rooms-your-sprints-h" className="min-w-0" headerClassName="pb-3 border-b border-[var(--border-light)]" titleClassName={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary}`}>
          <p className={`${textMuted} text-sm py-[18px]`}>No Sprints yet. Start one when you are ready to focus.</p>
        </WorkspaceRoomSection>
      </section>
    );
  }

  const copyInvite = (room) => {
    const url = room.join_url || `${window.location.origin}${joinPathFromUrl(room)}`;
    navigator.clipboard?.writeText(url);
    toast.success("Invite copied. Share it.");
  };

  const now = Date.now();
  const renderRoom = (room, organizationRoom = false) => {
    const next = (room.next_occurrences || [])[0];
    const nextMs = next ? new Date(next).getTime() : null;
    const isLive = nextMs != null && now >= nextMs - 5 * 60 * 1000 && now <= nextMs + 90 * 60 * 1000;
    const statusLabel = isLive
      ? "Live now"
      : next
        ? `Next: ${fmtRoomTime(next)}`
        : "No upcoming Sprints";
    return <WorkspaceRoomRow
      key={room.id}
      testId={`your-room-${room.id}`}
      title={room.name === "Instant room" ? "Sprint" : room.name}
      titleClassName={`text-base font-semibold ${textPrimary} truncate`}
      description={<span className={`flex items-center gap-1.5 ${isLive ? "text-app-action font-semibold" : textMuted}`}>
        {isLive && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-app-action" />}
        {statusLabel}
      </span>}
      descriptionClassName="mt-1 text-sm"
      className="py-[18px] flex flex-wrap items-center gap-x-5 gap-y-3.5"
      actionsClassName="flex items-center gap-2 shrink-0"
      joinLabel={organizationRoom ? "Join room" : "Rejoin"}
      joinTestId={`your-room-rejoin-${room.id}`}
      joinIcon={<DoorOpen className="h-4 w-4" aria-hidden="true" />}
      onJoin={() => navigate(withEnterNow(joinPathFromUrl(room)))}
      joinClassName={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${blackBtn(isDarkMode)} ${FOCUS_RING}`}
      controls={!organizationRoom && <button
        onClick={() => copyInvite(room)}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${ghostBtn(isDarkMode)} ${FOCUS_RING}`}
        data-testid={`your-room-copy-${room.id}`}
      >
        <Copy className="h-4 w-4" aria-hidden="true" /> Copy invite
      </button>}
    />;
  };

  return (
    <section data-testid="rooms-your-rooms" aria-labelledby={personalRooms.length > 0 || organizations.length === 0 ? "rooms-your-sprints-h" : `rooms-org-${organizations[0].id}`}>
      {personalRooms.length > 0 || organizations.length === 0 ? <>
        <WorkspaceRoomSection title="Your Sprints" headingId="rooms-your-sprints-h" className="min-w-0" headerClassName="pb-3 border-b border-[var(--border-light)]" titleClassName={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary}`} bodyClassName={rowDivider}>
          {personalRooms.length > 0
            ? personalRooms.map((room) => renderRoom(room))
            : <p className={`${textMuted} text-sm py-[18px]`}>No Sprints yet. Start one when you are ready to focus.</p>}
        </WorkspaceRoomSection>
      </> : null}
      {organizations.map((organization) => <WorkspaceRoomSection key={organization.id} title={organization.name} headingId={`rooms-org-${organization.id}`} description="Members only" testId={`your-rooms-org-${organization.id}`} className="mt-7 min-w-0" headerClassName="pb-3 border-b border-[var(--border-light)]" titleClassName={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary}`} descriptionClassName={`mt-2 text-xs ${textMuted}`} bodyClassName={`mt-1 ${rowDivider}`}>
        {organization.rooms.map((room) => renderRoom(room, true))}
      </WorkspaceRoomSection>)}
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* STARTING SOON                                                           */
/* ---------------------------------------------------------------------- */
const StartingSoonSection = ({ rooms, isDarkMode }) => {
  const [nowIso, setNowIso] = useState(null);

  // Grab a real clock without new Date() at render (durable-runtime safe path
  // is not needed here, this is plain CRA, but we tick from an effect so the
  // rolling phase stays honest). Seed on mount.
  useEffect(() => {
    const tick = () => setNowIso(Date.now());
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-muted)]";
  const rowDivider = isDarkMode ? "divide-y divide-neutral-800" : ROW_DIVIDER;

  const now = nowIso || 0;
  const in24h = now + 24 * 60 * 60 * 1000;

  // Upcoming scheduled occurrences within the next 24h (excludes anything live now).
  const upcoming = [];
  (rooms || []).forEach((room) => {
    (room.next_occurrences || []).forEach((iso) => {
      const t = new Date(iso).getTime();
      if (t > now + 5 * 60 * 1000 && t <= in24h) {
        upcoming.push({ id: `${room.id}-${iso}`, name: room.name, at: t, iso });
      }
    });
  });
  upcoming.sort((a, b) => a.at - b.at);

  // Global rolling sprint clock, when the next 90-min block begins.
  const rolling = now ? computeRollingPhase(now) : null;
  let nextGlobal = null;
  if (rolling) {
    const nextBlockStart = new Date(rolling.breakEndsAt).getTime();
    const mins = Math.max(0, Math.round((nextBlockStart - now) / 60000));
    nextGlobal = { at: nextBlockStart, minsAway: mins, phase: rolling.phase };
  }

  const fmtIn = (ms) => {
    const mins = Math.max(0, Math.round((ms - now) / 60000));
    if (mins < 60) return `in ${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `in ${h}h ${m}m` : `in ${h}h`;
  };

  if (!now) return null;

  return (
    <section data-testid="rooms-starting-soon" aria-labelledby="rooms-starting-soon-h">
      <ListHeader id="rooms-starting-soon-h" title="Starting soon" isDarkMode={isDarkMode} />
      <div className={rowDivider}>
        {/* Global rolling sprint, always honest, computed from the epoch clock. */}
        {nextGlobal && (
          <div
            className="py-4 flex items-center justify-between gap-4"
            data-testid="starting-soon-global"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className={`inline-flex h-9 w-9 items-center justify-center rounded-full border shrink-0 ${isDarkMode ? "border-neutral-800 text-neutral-300" : `${HAIRLINE} text-[var(--ink)]`}`}>
                <Clock className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${textPrimary} truncate`}>Next global sprint block</p>
                <p className={`text-xs ${textSecondary}`}>
                  Rolling 90-minute cycle. Currently {nextGlobal.phase}.
                </p>
              </div>
            </div>
            <p className={`text-sm font-semibold tabular-nums shrink-0 ${textPrimary}`}>
              {nextGlobal.minsAway < 1 ? "now" : `in ${nextGlobal.minsAway}m`}
            </p>
          </div>
        )}

        {upcoming.map((u) => (
          <div
            key={u.id}
            className="py-4 flex items-center justify-between gap-4"
            data-testid={`starting-soon-${u.id}`}
          >
            <div className="min-w-0">
              <p className={`text-[15px] font-semibold ${textPrimary} truncate`}>{u.name}</p>
              <p className={`text-[13px] ${textSecondary}`}>{fmtRoomTime(u.iso)}</p>
            </div>
            <p className={`text-sm font-semibold tabular-nums shrink-0 ${textPrimary}`}>{fmtIn(u.at)}</p>
          </div>
        ))}

        {upcoming.length === 0 && !nextGlobal && (
          <p className={`${textSecondary} text-sm py-4`}>Nothing scheduled in the next 24 hours.</p>
        )}
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* PAST ROOMS (yours), collapsed; hidden entirely if history 404s.        */
/* ---------------------------------------------------------------------- */
const PastRoomsSection = ({ isDarkMode }) => {
  const navigate = useNavigate();
  const [history, setHistory] = useState(null); // null = loading, false = unavailable, [] = empty
  const [open, setOpen] = useState(false);

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-muted)]";
  const rowDivider = isDarkMode ? "divide-y divide-neutral-800" : ROW_DIVIDER;

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!token) { setHistory(false); return; }
      try {
        const r = await fetch(`${API_URL}/api/scheduled-rooms/history`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (r.status === 404) { if (!cancelled) setHistory(false); return; }
        if (!r.ok) { if (!cancelled) setHistory(false); return; }
        const j = await r.json();
        if (!cancelled) setHistory(j.scheduled_rooms || j.rooms || []);
      } catch {
        if (!cancelled) setHistory(false);
      }
    };
    run();
    return () => { cancelled = true; };
  }, [API_URL, token]);

  // Endpoint not available yet (404) or errored, hide the section entirely.
  if (history === false) return null;
  // Loading, or genuinely no past rooms, keep it quiet.
  if (history === null || (Array.isArray(history) && history.length === 0)) return null;

  return (
    <section data-testid="rooms-past">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex items-baseline justify-between gap-4 w-full text-left pb-3 border-b rounded-sm ${isDarkMode ? "border-neutral-800" : "border-[#ECECF1]"} ${FOCUS_RING}`}
        data-testid="rooms-past-toggle"
      >
        <span className={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary}`}>
          Past rooms
        </span>
        <span className={`text-sm ${textSecondary}`}>{open ? "Hide" : `Show ${history.length}`}</span>
      </button>
      {open && (
        <div className={rowDivider}>
          {history.map((room) => (
            <div
              key={room.id}
              className="py-4 flex items-center justify-between gap-4"
              data-testid={`past-room-${room.id}`}
            >
              <div className="min-w-0">
                <p className={`text-[15px] font-semibold ${textPrimary} truncate`}>{room.name}</p>
                <p className={`text-[13px] ${textSecondary}`}>
                  {room.ended_at ? fmtRoomTime(room.ended_at) : room.last_occurrence ? fmtRoomTime(room.last_occurrence) : room.created_at ? fmtRoomTime(room.created_at) : "Completed"}
                </p>
              </div>
              <button
                onClick={() => navigate(joinPathFromUrl(room))}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${ghostBtn(isDarkMode)} ${FOCUS_RING}`}
                data-testid={`past-room-open-${room.id}`}
              >
                <DoorOpen className="h-4 w-4" aria-hidden="true" /> Open
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/* --- segmented control button --- */
const SegmentedBtn = ({ label, active, onClick, testId }) => (
  <button
    onClick={onClick}
    data-testid={testId}
    className={`px-4 py-1.5 text-xs font-semibold rounded-full transition-colors ${
      active ? "bg-app-action text-[var(--app-on-action)]" : "text-[var(--text-secondary)] hover:text-[var(--ink)]"
    }`}
  >
    {label}
  </button>
);

/* ---------------------------------------------------------------------- */
/* Hero, top-of-page panel anchoring the whole Coworking surface.         */
/* ---------------------------------------------------------------------- */
const CoworkingHero = ({ isDarkMode, eyebrow = "SPRINT WITH OTHERS", heading, sub, primaryCta, secondaryCta }) => {
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const panelBg = isDarkMode
    ? "bg-gradient-to-br from-[#202124] via-[#202124] to-[#202124] border-[#202124]"
    : `bg-[var(--surface)] ${HAIRLINE}`;

  return (
    <section
      className={`relative overflow-hidden rounded-[28px] border ${panelBg} p-6 sm:p-9 mb-8`}
      data-testid="coworking-hero"
    >
      <div className="grid md:grid-cols-[1.05fr_0.95fr] gap-10 items-center">
        {/* Copy column */}
        <div>
          <p className="mb-3 text-sm font-semibold text-app-action">{eyebrow}</p>
          <h1
            className={`font-heading font-semibold ${textPrimary} leading-[1.06] tracking-[-0.03em]`}
            style={{ fontSize: "clamp(1.875rem, 4vw, 2.25rem)" }}
          >
            {heading}
          </h1>
          <p className={`${textSecondary} mt-3.5 text-base leading-relaxed max-w-xl`}>
            {sub}
          </p>

          {/* Live social-proof counter, renders only when there's a real
              non-zero number to show. Drives conversion on cold blast traffic. */}
          <LiveCounter className="mt-5" testid="coworking-live-counter" />

          {/* Three-pill mechanics row, shows the cycle at a glance. */}
          <div className="mt-5 flex flex-wrap gap-2">
            <MechPill icon={<Lock className="h-3.5 w-3.5" />} label="Mics muted at start" />
            <MechPill icon={<Sparkles className="h-3.5 w-3.5" />} label="75 min focus" tone="hot" />
            <MechPill icon={<Coffee className="h-3.5 w-3.5" />} label="15 min break" />
            <MechPill icon={<Users className="h-3.5 w-3.5" />} label="Open to your team" />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {primaryCta}
            {secondaryCta}
          </div>
        </div>

        {/* Visual column, live room mockup. Hidden on small screens to keep
            the hero tight on phones. */}
        <div className="hidden md:block">
          <CoworkRoomMockup />
        </div>
      </div>
    </section>
  );
};

/* Live social-proof counter, public, unauthenticated. Hits the cached
 * /api/coworking/live-counter endpoint and renders the most relevant
 * non-zero metric. Renders NOTHING if everything is zero. */

const MechPill = ({ icon, label, tone }) => {
  const hot = tone === "hot";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border bg-[var(--surface)] ${HAIRLINE} ${
        hot ? "text-app-action" : "text-[var(--text-secondary)]"
      }`}
    >
      {icon}
      {label}
    </span>
  );
};

/* ---------------------------------------------------------------------- */
/* How a Sprint works, 3-step visual strip                                 */
/* ---------------------------------------------------------------------- */
const HowSprintRoomWorks = ({ isDarkMode }) => {
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const cardBg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";
  const border = isDarkMode ? "border-[#202124]" : "border-[var(--border-light)]";

  const steps = [
    {
      n: "01",
      title: "Start with one Commitment",
      body: "Start a Sprint or open an invitation link, then name the concrete action you will move forward.",
    },
    {
      n: "02",
      title: "Focus together",
      body: "When the Sprint starts, mics are muted so everyone can focus on their own Commitment.",
    },
    {
      n: "03",
      title: "Recover and see progress",
      body: "Use the recovery period to reset, share a win if you want, and carry your progress into the next Sprint.",
    },
  ];

  return (
    <section className="mb-10" data-testid="coworking-how-it-works">
      <SectionHeader label="How a Sprint works" isDarkMode={isDarkMode} />
      <div className="grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <div
            key={s.n}
            className={`rounded-2xl border ${border} ${cardBg} p-5 relative`}
            data-testid={`coworking-step-${s.n}`}
          >
            <p className="text-xs tracking-[0.12em] font-semibold text-app-action">{s.n}</p>
            <p className={`mt-2 font-heading text-lg font-semibold tracking-[-0.02em] ${textPrimary}`}>
              {s.title}
            </p>
            <p className={`${textSecondary} text-sm leading-relaxed mt-2`}>{s.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* Live now                                                                */
/* ---------------------------------------------------------------------- */
const LiveNowSection = ({ overview, loading, isDarkMode, setActiveTab }) => {
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const border = isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]";
  const cardBg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";

  const live = overview?.live_rooms || [];
  const lastRecap = overview?.last_recap;

  if (loading && !overview) {
    return <div className={`h-32 rounded-2xl ${cardBg} border ${border}`} />;
  }

  if (live.length === 0) {
    // Sprint just ended? Replace the quiet empty-state with the recap card.
    if (lastRecap && (lastRecap.items || []).length > 0) {
      return (
        <section data-testid="coworking-section-live">
          <SectionHeader label="Live now" isDarkMode={isDarkMode} />
          <SprintRecapInline recap={lastRecap} />
        </section>
      );
    }
    return (
      <section data-testid="coworking-section-live">
        <SectionHeader label="Live now" isDarkMode={isDarkMode} />
        {/* Mist empty state, Coral icon + bold headline + muted one-liner + ghost CTA */}
        <div className={`rounded-3xl border ${border} ${cardBg} py-12 px-8 text-center`}>
          <svg
            className={`w-10 h-10 mx-auto mb-4 ${isDarkMode ? "text-neutral-400" : "text-[var(--text-muted)]"}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
          </svg>
          <p className={`font-heading font-semibold text-lg tracking-[-0.02em] ${textPrimary} mb-1`}>The room is quiet.</p>
          <p className={`${textSecondary} text-sm mb-5 max-w-xs mx-auto`}>
            No sprints are running right now. Propose one below and pull your team in.
          </p>
          <button
            onClick={() => setActiveTab && setActiveTab("Focus")}
            className={`inline-flex items-center gap-1.5 rounded-full text-sm font-semibold px-5 py-2 transition-colors ${ghostBtn(isDarkMode)} ${FOCUS_RING}`}
            data-testid="coworking-go-focus-btn"
          >
            Go to Focus
          </button>
        </div>
      </section>
    );
  }

  return (
    <section data-testid="coworking-section-live">
      <SectionHeader label="Live now" tone="hot" isDarkMode={isDarkMode} />
      <div className="grid gap-3 sm:grid-cols-2">
        {live.map((r) => (
          <div
            key={r.livekit_room_name}
            /* White card + hairline; the pulsing LIVE eyebrow carries the energy.
               Dark literals untouched. */
            className={`rounded-2xl border p-5 relative overflow-hidden ${border} ${cardBg}`}
            data-testid={`coworking-live-room-${r.sprint_slot}`}
          >
            <div className="absolute top-4 right-4 flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-app-action" />
              <span className="text-xs tracking-[0.12em] font-semibold text-app-action">LIVE</span>
            </div>
            <p className={`text-[13px] ${textSecondary} mb-1`}>Sprint {r.sprint_slot} · {SPRINT_LABELS[r.sprint_slot] || ""}</p>
            <p className={`font-heading text-lg font-semibold tracking-[-0.02em] ${textPrimary}`}>
              {(r.joined_user_ids || []).length} {(r.joined_user_ids || []).length === 1 ? "member" : "members"} sprinting
            </p>
            <p className={`text-xs ${textSecondary} mt-1 capitalize`}>{r.phase} phase</p>
          </div>
        ))}
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* Today                                                                   */
/* ---------------------------------------------------------------------- */
const TodaySection = ({ overview, isDarkMode }) => {
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const border = isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]";

  const schedule = overview?.todays_schedule || [];
  // Group by slot
  const bySlot = {};
  schedule.forEach((s) => {
    if (!bySlot[s.sprint_slot]) bySlot[s.sprint_slot] = { ...s, agents: [] };
    bySlot[s.sprint_slot].agents.push(s);
  });
  const slots = Object.values(bySlot).sort((a, b) => a.sprint_slot - b.sprint_slot);

  return (
    <section data-testid="coworking-section-today">
      <SectionHeader label="Today" isDarkMode={isDarkMode} />
      {/* Inline Sprint Sync widget, propose + active syncs */}
      <SprintSyncWidget isDarkMode={isDarkMode} />

      {slots.length === 0 ? (
        <p className={`${textSecondary} text-sm`}>No one has scheduled a sprint yet today.</p>
      ) : (
        <div className="space-y-3 mt-2">
          {slots.map((slot) => (
            <div
              key={slot.sprint_slot}
              className={`rounded-2xl border ${border} ${isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]"} px-5 py-4`}
              data-testid={`coworking-today-slot-${slot.sprint_slot}`}
            >
              <div className="flex items-center justify-between mb-3">
                <p className={`text-sm font-semibold ${textPrimary}`}>
                  Sprint {slot.sprint_slot} · {SPRINT_LABELS[slot.sprint_slot]}
                </p>
                <p className={`text-xs tabular-nums ${textSecondary}`}>{slot.start} to {slot.end}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {slot.agents.map((a) => (
                  <div
                    key={a.user_id}
                    className={`flex items-center gap-2 rounded-full pl-1 pr-3 py-1 border ${border} ${isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]"}`}
                    title={a.first_title}
                  >
                    <Avatar name={a.name} picture={a.picture} size={22} />
                    <span className={`text-xs font-medium ${textPrimary}`}>{a.name}</span>
                    {a.count > 1 && <span className={`text-[10px] ${textSecondary}`}>×{a.count}</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

/* ---------------------------------------------------------------------- */
/* Recent                                                                  */
/* ---------------------------------------------------------------------- */
const REACTION_ICONS = { fire: Flame, target: Target, muscle: Dumbbell };

const RecentSection = ({ overview, onReact, isDarkMode, myUserId }) => {
  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";

  const recent = overview?.recent_completions || [];

  return (
    <section data-testid="coworking-section-recent">
      <SectionHeader label="Recent work" isDarkMode={isDarkMode} />
      {recent.length === 0 ? (
        <p className={`${textSecondary} text-sm`}>Nothing closed in the last 24 hours. Yet.</p>
      ) : (
        <div className={isDarkMode ? "divide-y divide-neutral-800" : ROW_DIVIDER}>
          {recent.map((item) => (
              <div
                key={item.id}
                className="py-4 flex items-center gap-4"
                data-testid={`coworking-recent-${item.id}`}
              >
                <Avatar name={item.name} picture={item.picture} size={32} />
                <div className="flex-1 min-w-0">
                  <p className={`text-sm ${textPrimary}`}>
                    <span className="font-semibold">{item.name}</span>{" "}
                    <span className={textSecondary}>closed</span>{" "}
                    <span className="font-medium">{item.title}</span>
                  </p>
                  <p className={`text-xs ${textSecondary} mt-0.5`}>
                    {formatAgo(item.completed_at)}
                    {item.sprint_slot ? ` · Sprint ${item.sprint_slot}` : ""}
                  </p>
                </div>
                {item.user_id !== myUserId && (
                  <ReactionRow
                    item={item}
                    onChange={onReact}
                    isDarkMode={isDarkMode}
                  />
                )}
              </div>
            ))}
        </div>
      )}
    </section>
  );
};

const ReactionRow = ({ item, onChange, isDarkMode }) => {
  const [busy, setBusy] = useState(null);
  const [local, setLocal] = useState({
    counts: item.reaction_counts || {},
    mine: new Set(item.my_reactions || []),
  });

  // Reset local state if the parent feeds in new server counts (post-refetch).
  useEffect(() => {
    setLocal({
      counts: item.reaction_counts || {},
      mine: new Set(item.my_reactions || []),
    });
  }, [item]);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const tap = async (reaction) => {
    if (busy) return;
    setBusy(reaction);
    // optimistic
    const next = { ...local, counts: { ...local.counts }, mine: new Set(local.mine) };
    if (next.mine.has(reaction)) {
      next.mine.delete(reaction);
      next.counts[reaction] = Math.max(0, (next.counts[reaction] || 1) - 1);
    } else {
      next.mine.add(reaction);
      next.counts[reaction] = (next.counts[reaction] || 0) + 1;
    }
    setLocal(next);
    try {
      const r = await fetch(`${API_URL}/api/commitments/${item.id}/react`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ reaction }),
      });
      if (!r.ok) {
        toast.error("Could not react.");
        // revert
        setLocal({ counts: item.reaction_counts || {}, mine: new Set(item.my_reactions || []) });
      } else {
        const j = await r.json();
        setLocal({ counts: j.counts || {}, mine: new Set(j.my_reactions || []) });
      }
    } finally {
      setBusy(null);
      if (typeof onChange === "function") onChange();
    }
  };

  return (
    <div className="flex items-center gap-1 shrink-0">
      {["fire", "target", "muscle"].map((rx) => {
        const c = local.counts[rx] || 0;
        const mine = local.mine.has(rx);
        return (
          <button
            key={rx}
            onClick={() => tap(rx)}
            data-testid={`coworking-react-${item.id}-${rx}`}
            aria-label={`React with ${rx}`}
            className={`min-h-11 min-w-11 rounded-full px-2 py-1 text-xs flex items-center justify-center gap-1 transition-colors ${
              mine
                ? "bg-app-action/20 ring-1 ring-app-action"
                : isDarkMode
                  ? "hover:bg-neutral-800"
                  : "hover:bg-[#F6F6F9]"
            } ${FOCUS_RING}`}
            title={rx}
          >
            {(() => { const Icon = REACTION_ICONS[rx]; return <Icon size={16} strokeWidth={1.5} aria-hidden="true" />; })()}
            {c > 0 && <span className="font-semibold tabular-nums">{c}</span>}
          </button>
        );
      })}
    </div>
  );
};

/* ---------------------------------------------------------------------- */
/* Bits                                                                    */
/* ---------------------------------------------------------------------- */
/* A small section label with a static live indicator. */
const SectionHeader = ({ label, tone, isDarkMode }) => (
  <div className="flex items-center gap-3 mb-4">
    <p className="inline-flex items-center gap-2 text-sm font-semibold text-app-action">
      {tone === "hot" && (
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-app-action" />
      )}
      {label}
    </p>
    <div className={`h-px flex-1 ${isDarkMode ? "bg-neutral-800" : "bg-[#ECECF1]"}`} />
  </div>
);

/* List heading: heading font, 22px, 600, hairline underneath. Used for the
 * hairline-separated lists (Your Sprints, Starting soon). */
const ListHeader = ({ id, title, isDarkMode }) => (
  <div className={`flex items-baseline justify-between gap-4 pb-3 border-b ${isDarkMode ? "border-neutral-800" : "border-[#ECECF1]"}`}>
    <h2
      id={id}
      className={`m-0 font-heading text-[22px] font-semibold tracking-[-0.02em] ${isDarkMode ? "text-white" : "text-[var(--ink)]"}`}
    >
      {title}
    </h2>
  </div>
);

/* Status pill with a dot (open / always on). */
const StatusPill = ({ children, isDarkMode }) => (
  <span
    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
      isDarkMode ? "bg-emerald-500/10 text-emerald-300" : "bg-[#EAF5EE] text-[#2F7A4A]"
    }`}
  >
    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${isDarkMode ? "bg-emerald-300" : "bg-[#2F7A4A]"}`} />
    {children}
  </span>
);

const Avatar = ({ name, picture, size = 28 }) => {
  const initial = (name || "?").charAt(0).toUpperCase();
  if (picture) {
    return (
      <img
        src={picture}
        alt={name || ""}
        style={{ width: size, height: size }}
        className="rounded-full object-cover"
        onError={(e) => { e.currentTarget.style.display = "none"; }}
      />
    );
  }
  return (
    <div
      className="rounded-full bg-app-action/20 text-app-action font-bold flex items-center justify-center shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
    >
      {initial}
    </div>
  );
};

const formatAgo = (iso) => {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  const ms = Date.now() - then;
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

export default CoworkingPage;
