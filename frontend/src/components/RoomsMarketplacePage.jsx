import React, { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import UltradiaNav from "./ultradia/UltradiaNav";
import UltradiaFooter from "./ultradia/UltradiaFooter";
import CreateRoomNowButton from "./CreateRoomNowButton";
import LiveCounter from "./LiveCounter";
import LiveRoomsPulse from "./LiveRoomsPulse";
import ScheduledRoomsSection from "./ScheduledRoomsSection";

/**
 * RoomsMarketplacePage, public directory of all shareable Sprint Rooms.
 *
 * Layout:
 *   1) Hero
 *   2) Filter rail: category chips + "Prefer favorites" toggle (auth only)
 *   3) Live Now strip
 *   4) Starting Soon strip
 *   5) Upcoming Sprints grid, enriched cards with host social proof
 *
 * Mounted at `/rooms` (public, no auth needed for browsing).
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const CATEGORIES = [
  { k: null,            l: "All",          color: "var(--ink)" },
  { k: "cold_calling",  l: "Outreach", color: "var(--app-action)" },
  { k: "listing_prep",  l: "Project Prep", color: "var(--app-action)" },
  { k: "admin",         l: "Admin",        color: "var(--text-secondary)" },
  { k: "heads_down",    l: "Heads Down",   color: "var(--ink)" },
  { k: "misc",          l: "Misc",         color: "var(--app-action)" },
];

const categoryLabel = (k) => CATEGORIES.find((c) => c.k === k)?.l || null;
const categoryColor = (k) => CATEGORIES.find((c) => c.k === k)?.color || "var(--text-secondary)";

// =============================================================================
// Sample private rooms, so a cold visitor who clicks "See live rooms" always
// lands on a populated, lively directory instead of an empty state. These are
// representative (not real) rooms, so they are flagged `is_sample` + private and
// are NOT joinable: each is labeled "Private" with a lock and has no join link.
// Times are computed relative to page load so some read "Live now" / "Soon".
// =============================================================================
const SAMPLE_PICS = {
  sarah:  "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&w=200&h=200&q=80&crop=faces",
  marcus: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&h=200&q=80&crop=faces",
  david:  "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=200&h=200&q=80&crop=faces",
};

const buildSampleRooms = () => {
  const t = Date.now();
  const at = (mins) => [new Date(t + mins * 60000).toISOString()];
  return [
    {
      id: "sample-cold-calls", is_sample: true, privacy: "private",
      name: "Morning Outreach", description: "Dial block. Headphones on, list open. We make the calls we have been avoiding.",
      owner_name: "Sarah Whitman", owner_title: "Founder · Austin, TX", owner_picture: SAMPLE_PICS.sarah,
      category: "cold_calling", duration_minutes: 90, next_occurrences: at(-12),
      recurrence: { kind: "daily", start_local_time: "8:00 AM" },
      owner_total_sprints: 1240, owner_current_streak: 18, owner_member_since: "2024-02-01", owner_timezone: "America/Chicago",
    },
    {
      id: "sample-heads-down", is_sample: true, privacy: "private",
      name: "Heads-Down Deep Work", description: "Cameras on, mics muted, no talking. Pure execution for 90 minutes.",
      owner_name: "Priya Patel", owner_title: "Manager · Chicago, IL", owner_picture: null,
      category: "heads_down", duration_minutes: 90, next_occurrences: at(-3),
      recurrence: { kind: "weekly", days_of_week: [0, 2, 4], start_local_time: "9:30 AM" },
      owner_total_sprints: 860, owner_current_streak: 7, owner_member_since: "2024-05-01", owner_timezone: "America/Chicago",
    },
    {
      id: "sample-listing-prep", is_sample: true, privacy: "private",
      name: "Project Prep Power Hour", description: "Slides, docs, and final edits. Get the deck done before lunch.",
      owner_name: "Marcus Lee", owner_title: "Designer · Seattle, WA", owner_picture: SAMPLE_PICS.marcus,
      category: "listing_prep", duration_minutes: 60, next_occurrences: at(26),
      recurrence: { kind: "daily", start_local_time: "10:00 AM" },
      owner_total_sprints: 540, owner_current_streak: 12, owner_member_since: "2024-07-01", owner_timezone: "America/Los_Angeles",
    },
    {
      id: "sample-admin", is_sample: true, privacy: "private",
      name: "Admin & Inbox Zero", description: "CRM cleanup, follow-ups, paperwork. Clear the backlog together.",
      owner_name: "David Kim", owner_title: "Consultant · Denver, CO", owner_picture: SAMPLE_PICS.david,
      category: "admin", duration_minutes: 60, next_occurrences: at(42),
      recurrence: { kind: "daily", start_local_time: "1:00 PM" },
      owner_total_sprints: 410, owner_current_streak: 5, owner_member_since: "2024-09-01", owner_timezone: "America/Denver",
    },
    {
      id: "sample-afternoon", is_sample: true, privacy: "private",
      name: "Afternoon Sprint Block", description: "The 2pm slump killer. Two back-to-back sprints with a real break.",
      owner_name: "Elena Ruiz", owner_title: "Team Lead · Miami, FL", owner_picture: null,
      category: "heads_down", duration_minutes: 90, next_occurrences: at(180),
      recurrence: { kind: "daily", start_local_time: "2:00 PM" },
      owner_total_sprints: 1520, owner_current_streak: 24, owner_member_since: "2023-11-01", owner_timezone: "America/New_York",
    },
    {
      id: "sample-evening", is_sample: true, privacy: "private",
      name: "Evening Follow-Ups", description: "End the day clean. Return every call and text before you log off.",
      owner_name: "James O'Brien", owner_title: "Writer · Boston, MA", owner_picture: null,
      category: "cold_calling", duration_minutes: 60, next_occurrences: at(300),
      recurrence: { kind: "weekly", days_of_week: [0, 1, 2, 3, 4], start_local_time: "5:00 PM" },
      owner_total_sprints: 690, owner_current_streak: 9, owner_member_since: "2024-04-01", owner_timezone: "America/New_York",
    },
  ];
};

const isPrivateRoom = (room) => !!(room.is_sample || room.privacy === "private");

const LockIcon = ({ className = "h-3.5 w-3.5" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const RoomsMarketplacePage = ({ user }) => {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState("");
  const [fetchFailed, setFetchFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [category, setCategory] = useState(null);
  const [preferFav, setPreferFav] = useState(false);
  // Client-side pagination for the Upcoming Sprints list (20 + Load more).
  const [laterVisible, setLaterVisible] = useState(20);

  // Sample private rooms, stable for the session, always shown so the
  // directory never looks empty for a cold visitor.
  const sampleRooms = useMemo(() => buildSampleRooms(), []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const fetchRooms = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (preferFav) params.set("prefer_favorites", "true");
      const token = localStorage.getItem("ultradia-token");
      const r = await fetch(`${API_URL}/api/rooms/discover?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!r.ok) throw new Error("Could not load rooms.");
      const j = await r.json();
      setRooms(j.rooms || []);
      setFetchFailed(false);
    } catch (e) {
      setError(e.message || "Could not load rooms.");
      setFetchFailed(true);
      setRooms([]);
    }
  }, [category, preferFav]);

  useEffect(() => { fetchRooms(); }, [fetchRooms]);

  const toggleFavorite = useCallback(async (room) => {
    const token = localStorage.getItem("ultradia-token");
    if (!token) {
      toast.message("Sign in to save favorites");
      navigate(`/auth?mode=login&next=/rooms`);
      return;
    }
    const next = !room.is_favorite;
    // Optimistic update
    setRooms((rs) => rs?.map((r) => r.id === room.id ? { ...r, is_favorite: next } : r));
    try {
      const r = await fetch(`${API_URL}/api/rooms/${room.id}/favorite`, {
        method: next ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error();
      toast.success(next ? "Added to favorites" : "Removed from favorites");
    } catch {
      // Roll back
      setRooms((rs) => rs?.map((r) => r.id === room.id ? { ...r, is_favorite: !next } : r));
      toast.error("Couldn't update favorite");
    }
  }, [navigate]);

  // Real rooms (when any) sit above the sample private rooms.
  const combined = useMemo(() => {
    if (rooms === null) return null;
    const filteredSamples = category
      ? sampleRooms.filter((s) => s.category === category)
      : sampleRooms;
    return [...rooms, ...filteredSamples];
  }, [rooms, sampleRooms, category]);

  const { featured, liveNow, startingSoon, later } = useMemo(() => {
    if (!combined) return { featured: [], liveNow: [], startingSoon: [], later: [] };
    const feat = [], live = [], soon = [], rest = [];
    for (const r of combined) {
      if (!r.next_occurrences?.length) continue;
      const start = new Date(r.next_occurrences[0]).getTime();
      const duration = (r.duration_minutes || 90) * 60_000;
      const end = start + duration;
      const t = now.getTime();
      // Featured rooms get their own marquee section regardless of timing.
      if (r.featured && !(t >= start - 60_000 && t < end)) {
        feat.push(r);
        continue;
      }
      if (t >= start - 60_000 && t < end) live.push(r);
      else if (start - t < 60 * 60_000 && start - t > 0) soon.push(r);
      else rest.push(r);
    }
    return { featured: feat, liveNow: live, startingSoon: soon, later: rest };
  }, [combined, now]);

  return (
    <div className="min-h-screen bg-[var(--canvas)] font-body text-[var(--ink)]" data-testid="rooms-page-shell">
      <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} />

      <section className="mx-auto max-w-[640px] px-6 pb-8 pt-12 sm:px-8">
        <p className="text-xs sm:text-[13px] tracking-[0.12em] uppercase text-app-action font-semibold mb-3">
          Public Sprint Rooms
        </p>
        <h1 className="font-heading text-[var(--ink)] font-semibold text-4xl sm:text-5xl leading-[1.04] tracking-[-0.035em] max-w-3xl">
          <span className="text-[#8A8A99]">Drop into a room.</span>
          <br />
          First sprint is on us.
        </h1>
        <p className="mt-5 text-[var(--text-secondary)] text-base sm:text-lg leading-[1.6] max-w-2xl">
          Real people. Real cameras. Real work. See who is sprinting right now, then open your own room in one click.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <CreateRoomNowButton variant="public" authed={!!user} />
          <LiveCounter noun="person" nounPlural="people" testid="rooms-live-counter" showAvatars />
          <LiveRoomsPulse authed={!!user} />
        </div>
      </section>

      {/* The signed-in user's own recurring/one-off Sprint Rooms. Gated on
          `user` because ScheduledRoomsSection needs an auth token; without one
          it would sit on its loading skeleton forever. */}
      {user && (
        <section className="member-page mx-auto mb-12 max-w-[640px] px-6 sm:px-8">
          <ScheduledRoomsSection />
        </section>
      )}

      {/* Filter rail */}
      <section className="member-page mx-auto mb-8 max-w-[640px] px-6 sm:px-8" data-testid="rooms-filter-rail">
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.k || "all"}
              onClick={() => setCategory(c.k)}
              className={`min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                category === c.k
                  ? "bg-[var(--ink)] text-white border-transparent"
                   : "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border-light)] hover:border-[var(--ink)]"
              } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2`}
              aria-pressed={category === c.k}
              data-testid={`rooms-filter-${c.k || "all"}`}
            >
              {c.l}
            </button>
          ))}
          {user && (
            <button
              onClick={() => setPreferFav((v) => !v)}
              className={`ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                preferFav
                  ? "bg-[var(--ink)] text-white border-transparent"
                   : "bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border-light)] hover:border-[var(--ink)]"
              } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2`}
              aria-pressed={preferFav}
              data-testid="rooms-prefer-favorites"
            >
              <HeartIcon filled={preferFav} className="h-3.5 w-3.5" />
              Prefer favorites
            </button>
          )}
        </div>
      </section>

      <section className="member-page mx-auto max-w-[640px] px-6 pb-24 sm:px-8" data-testid="rooms-marketplace">
        {combined === null ? (
          <SkeletonGrid />
        ) : combined.length === 0 ? (
          <EmptyState error={error} fetchFailed={fetchFailed} filtered={!!category} onNavigate={navigate} onClearFilter={() => setCategory(null)} />
        ) : (
          <>
            {featured.length > 0 && (
              <FeaturedSection rooms={featured} now={now} onFavorite={toggleFavorite} />
            )}
            {liveNow.length > 0 && (
              <LiveStrip
                kicker="Happening right now"
                accent="var(--recovery)"
                rooms={liveNow}
                live
                onFavorite={toggleFavorite}
                testid="live-now-strip"
                className={featured.length > 0 ? "mt-12" : ""}
              />
            )}
            {startingSoon.length > 0 && (
              <LiveStrip
                kicker="Starting in the next hour"
                accent="var(--app-action)"
                rooms={startingSoon}
                onFavorite={toggleFavorite}
                testid="starting-soon-strip"
                className={liveNow.length > 0 ? "mt-8" : ""}
              />
            )}
            {later.length > 0 && (
              <>
                <h2 className="mt-12 mb-6 border-b border-[var(--border-light)] pb-3 font-heading text-[22px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                  Upcoming Sprints
                </h2>
                <div className="grid grid-cols-1 gap-4">
                  {later.slice(0, laterVisible).map((r) => <RoomCard key={r.id} room={r} now={now} onFavorite={toggleFavorite} />)}
                </div>
                {later.length > laterVisible && (
                  <div className="flex justify-center mt-6">
                    <button
                      onClick={() => setLaterVisible((n) => n + 20)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-6 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--section-tint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2"
                      data-testid="rooms-load-more"
                    >
                      Load more rooms
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>

      <UltradiaFooter />
    </div>
  );
};

// =============================================================================
// FeaturedSection, admin-pinned "anchor" rooms. Always at the top of /rooms.
// Editorially curated so cold visitors and Google's crawler never see an empty
// directory. Three columns on desktop, Coral ribbon, "Featured" badge.
// =============================================================================
const FeaturedSection = ({ rooms, now, onFavorite }) => (
  <div data-testid="featured-rooms-section">
    <div className="flex items-center gap-2 mb-4">
      <StarIcon className="h-4 w-4 text-app-action" filled />
      <p className="text-xs tracking-[0.12em] uppercase font-semibold text-app-action">
        Featured rooms
      </p>
      <span className="text-xs tracking-[0.12em] uppercase font-semibold text-[var(--text-muted)]">· {rooms.length}</span>
    </div>
    <div className="grid grid-cols-1 gap-4">
      {rooms.map((r) => <RoomCard key={r.id} room={r} now={now} onFavorite={onFavorite} />)}
    </div>
  </div>
);

const StarIcon = ({ filled, className = "h-4 w-4" }) => (
  <svg className={className} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

// =============================================================================
// Live Strip, a compact view of sessions that are open or starting soon.
// =============================================================================
const LiveStrip = ({ kicker, accent, rooms, live = false, testid, className = "", onFavorite }) => (
  <div className={className} data-testid={testid}>
    <div className="flex items-center gap-2 mb-4">
      <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: accent }} />
      <p className="text-sm font-medium" style={{ color: accent }}>
        {kicker}
      </p>
      <span className="text-xs tracking-[0.12em] uppercase font-semibold text-[var(--text-muted)]">· {rooms.length}</span>
    </div>
    <div className="flex gap-4 overflow-x-auto pb-2 -mx-6 px-6 lg:mx-0 lg:px-0 snap-x">
      {rooms.map((r) => {
        const priv = isPrivateRoom(r);
        const inner = (
          <>
            <div className="flex items-center gap-3 pr-7">
              <div className="h-10 w-10 rounded-full bg-[#F2F2F6] ring-1 ring-[var(--border-light)] flex items-center justify-center text-app-action text-sm font-bold shrink-0 overflow-hidden">
                {r.owner_picture ? (
                  <img src={r.owner_picture} alt={r.owner_name} className="h-full w-full object-cover" />
                ) : (
                  (r.owner_name || "?").charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--ink)] truncate">
                  {r.name}
                </p>
                <p className="text-xs text-[var(--text-secondary)] truncate">w/ {r.owner_name}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] rounded-full px-2.5 py-1"
                style={{ background: `color-mix(in srgb, ${accent} 8%, transparent)`, color: accent, border: `1px solid color-mix(in srgb, ${accent} 25%, transparent)` }}
              >
                {live && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />}
                {live ? "Live now" : humanCountdown(new Date(r.next_occurrences[0]).getTime() - Date.now())}
              </span>
              {priv ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-muted)]" data-testid={`live-private-${r.id}`}>
                  <LockIcon className="h-3 w-3" /> Private
                </span>
              ) : (
                <span className="text-xs font-semibold text-[var(--ink)]">Join →</span>
              )}
            </div>
          </>
        );
        return (
          <div
            key={r.id}
            className="relative w-72 shrink-0 snap-start rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4"
            style={live ? { borderColor: accent } : undefined}
            data-testid={`live-card-${r.id}`}
          >
            {!priv && <FavoriteHeart room={r} onFavorite={onFavorite} className="absolute top-3 right-3" />}
            {priv ? (
              <div className="block cursor-default" title="This room is private">{inner}</div>
            ) : (
              <a href={r.join_url} className="block">{inner}</a>
            )}
          </div>
        );
      })}
    </div>
  </div>
);

// =============================================================================
// RoomCard, rich host profile + category badge + favorite heart.
// =============================================================================
const RoomCard = ({ room, now, onFavorite }) => {
  const recurrenceLabel = useMemo(() => {
    const rec = room.recurrence || {};
    if (rec.kind === "once") return `Once · ${rec.first_date}`;
    if (rec.kind === "daily") return `Every weekday · ${rec.start_local_time}`;
    if (rec.kind === "weekly") {
      const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const days = (rec.days_of_week || []).map((d) => names[d]).join("/");
      return `Every ${days || "week"} · ${rec.start_local_time}`;
    }
    return rec.kind || "";
  }, [room.recurrence]);

  const memberSince = useMemo(() => {
    if (!room.owner_member_since) return null;
    try {
      const d = new Date(room.owner_member_since);
      return d.toLocaleString(undefined, { month: "short", year: "numeric" });
    } catch { return null; }
  }, [room.owner_member_since]);

  if (!room.next_occurrences?.length) return null;
  const nextStart = new Date(room.next_occurrences[0]);
  const ms = nextStart.getTime() - now.getTime();
  const catLabel = categoryLabel(room.category);
  const catColor = categoryColor(room.category);
  const priv = isPrivateRoom(room);

  return (
    <article
      className="relative flex flex-col rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6"
      data-testid={`marketplace-room-${room.id}`}
    >
      {!priv && <FavoriteHeart room={room} onFavorite={onFavorite} className="absolute top-4 right-4" />}

      {/* Private badge, sample/private rooms cannot be joined */}
      {priv && (
        <span
          className="absolute top-4 right-4 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.16em] rounded-full px-2 py-0.5 text-[var(--text-secondary)] bg-[var(--surface)] border border-[var(--border-light)]"
          data-testid={`marketplace-room-${room.id}-private`}
        >
          <LockIcon className="h-2.5 w-2.5" />
          Private
        </span>
      )}

      {/* Featured star ribbon */}
      {room.featured && (
        <span
          className="self-start mb-2 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.16em] rounded-full px-2 py-0.5 text-app-action bg-[var(--surface)] border border-[var(--border-light)]"
          data-testid={`marketplace-room-${room.id}-featured`}
        >
          <StarIcon filled className="h-2.5 w-2.5" />
          Featured
        </span>
      )}

      {/* Category badge */}
      {catLabel && (
        <span
          className="self-start mb-3 inline-flex items-center text-[10px] font-semibold uppercase tracking-[0.16em] rounded-full px-2.5 py-0.5"
          style={{ background: `color-mix(in srgb, ${catColor} 8%, transparent)`, color: catColor, border: `1px solid color-mix(in srgb, ${catColor} 25%, transparent)` }}
          data-testid={`marketplace-room-${room.id}-category`}
        >
          {catLabel}
        </span>
      )}

      {/* Host */}
      <div className="flex items-start gap-3 mb-4 pr-8">
        <div className="h-11 w-11 rounded-full bg-[#F2F2F6] ring-1 ring-[var(--border-light)] flex items-center justify-center text-app-action text-base font-bold shrink-0 overflow-hidden">
          {room.owner_picture ? (
            <img src={room.owner_picture} alt={room.owner_name} className="h-full w-full object-cover" />
          ) : (
            (room.owner_name || "?").charAt(0).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--ink)] truncate">{room.owner_name}</p>
          {room.owner_title && (
            <p className="text-xs text-[var(--text-secondary)] truncate" data-testid={`marketplace-room-${room.id}-title`}>
              {room.owner_title}
            </p>
          )}
        </div>
      </div>

      {/* Room name + desc */}
      <h3 className="font-heading text-xl font-semibold tracking-[-0.02em] text-[var(--ink)] leading-snug">
        {room.name}
      </h3>
      {room.description && (
        <p className="text-sm text-[var(--text-secondary)] mt-2 leading-[1.55] line-clamp-3">{room.description}</p>
      )}

      {/* Host social proof */}
      <div className="mt-4 flex flex-wrap gap-1.5" data-testid={`marketplace-room-${room.id}-proof`}>
        {room.owner_total_sprints > 0 && <Chip label={`${room.owner_total_sprints.toLocaleString()} sprints`} accent="var(--app-action)" />}
        {room.owner_current_streak > 0 && <Chip label={`${room.owner_current_streak}-day streak`} accent="var(--app-action)" />}
        {memberSince && <Chip label={`Since ${memberSince}`} muted />}
        {room.owner_timezone && <Chip label={room.owner_timezone.replace(/_/g, " ")} muted />}
      </div>

      {/* Next Sprint */}
      <div className="mt-5 pt-5 border-t border-[#ECECF1]">
        <p className="text-xs uppercase tracking-[0.12em] font-semibold text-app-action mb-1.5">Next Sprint</p>
        <p className="text-sm font-semibold text-[var(--ink)] tabular-nums">
          {nextStart.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
        </p>
        <CountdownPill ms={ms} />
        <p className="text-xs text-[var(--text-secondary)] mt-2">{recurrenceLabel} · {room.duration_minutes || 90} min</p>
      </div>

      {/* CTA */}
      <div className="mt-5 pt-5 border-t border-[#ECECF1]">
        {priv ? (
          <div
            className="flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold bg-[var(--surface)] text-[var(--text-muted)] border border-[#DCDCE4] cursor-not-allowed select-none"
            title="This room is private"
            data-testid={`marketplace-private-cta-${room.id}`}
          >
            <LockIcon className="h-3.5 w-3.5" />
            Private room
          </div>
        ) : (
          <a
            href={room.join_url}
            className="block text-center rounded-full px-5 py-2.5 text-sm font-semibold bg-[var(--ink)] text-white hover:bg-[#2A2A36] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2"
            data-testid={`marketplace-join-${room.id}`}
          >
            Join this room
          </a>
        )}
      </div>
    </article>
  );
};

const FavoriteHeart = ({ room, onFavorite, className = "" }) => (
  <button
    type="button"
    onClick={(e) => { e.preventDefault(); e.stopPropagation(); onFavorite?.(room); }}
    className={`p-1.5 rounded-full hover:bg-[#F6F6F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2 ${className}`}
    aria-label={room.is_favorite ? "Remove favorite" : "Add to favorites"}
    data-testid={`marketplace-fav-${room.id}`}
    data-favorite={room.is_favorite ? "true" : "false"}
  >
    <HeartIcon filled={room.is_favorite} />
  </button>
);

const HeartIcon = ({ filled, className = "h-4 w-4" }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill={filled ? "var(--app-action)" : "none"}
    stroke={filled ? "var(--app-action)" : "currentColor"}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
  </svg>
);

const Chip = ({ label, accent, muted }) => {
  const style = muted
    ? { background: "var(--surface)", color: "var(--text-secondary)", border: "1px solid var(--border-light)" }
    : { background: `color-mix(in srgb, ${accent} 8%, transparent)`, color: accent, border: `1px solid color-mix(in srgb, ${accent} 25%, transparent)` };
  return (
    <span
      className="inline-flex items-center text-[10.5px] font-semibold uppercase tracking-[0.1em] rounded-full px-2 py-0.5"
      style={style}
    >
      {label}
    </span>
  );
};

const CountdownPill = ({ ms }) => {
  const label = humanCountdown(ms);
  const isSoon = ms < 90 * 60 * 1000 && ms > 0;
  return (
    <span
      className={`inline-flex items-center gap-1.5 mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] rounded-full px-2.5 py-1 ${
        isSoon
          ? "bg-app-action/10 text-app-action border border-app-action/25"
          : "bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border-light)]"
      }`}
    >
      {isSoon && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-app-action" />}
      {label}
    </span>
  );
};

const humanCountdown = (ms) => {
  if (ms <= 0) return "Live now";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return `In ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rem = minutes - hours * 60;
    return rem > 0 ? `In ${hours}h ${rem}m` : `In ${hours}h`;
  }
  const days = Math.floor(hours / 24);
  return `In ${days}d`;
};

const SkeletonGrid = () => (
  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
    {[0, 1, 2].map((i) => (
      <div key={i} className="h-80 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]" />
    ))}
  </div>
);

const EmptyState = ({ error, fetchFailed, filtered, onNavigate, onClearFilter }) => (
  <div className="rounded-[28px] border border-[var(--border-light)] bg-[var(--surface)] p-12 text-center max-w-2xl mx-auto">
    <p className="text-xs tracking-[0.12em] font-semibold text-app-action">
      {fetchFailed ? "COULD NOT LOAD ROOMS" : filtered ? "NO ROOMS IN THIS CATEGORY" : "NO PUBLIC ROOMS YET"}
    </p>
    <h2 className="font-heading text-2xl font-semibold tracking-[-0.03em] text-[var(--ink)] mt-3">
      {fetchFailed ? "Something went sideways." : filtered ? "Nobody's running one yet." : "Be the first to open one."}
    </h2>
    <p className="text-base text-[var(--text-secondary)] mt-3 max-w-md mx-auto leading-[1.55]">
      {fetchFailed
        ? "We couldn't reach the rooms directory. Refresh in a moment or come back shortly."
        : filtered
          ? "Try a different category, or schedule one yourself and we'll add it to the directory."
          : "Schedule a recurring Sprint Room and toggle \u201CAnyone with the link\u201D. It will land here so other members can drop in."}
    </p>
    {error && <p className="text-xs text-[var(--text-secondary)] mt-3">{error}</p>}
    {fetchFailed ? (
      <button
        onClick={() => window.location.reload()}
        className="mt-6 inline-block rounded-full px-6 py-2.5 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
        data-testid="marketplace-retry-btn"
      >
        Try again
      </button>
    ) : filtered ? (
      <button
        onClick={onClearFilter}
        className="mt-6 inline-block rounded-full px-6 py-2.5 text-sm font-semibold bg-[var(--ink)] text-white hover:bg-[#2A2A36] transition-colors"
        data-testid="marketplace-clear-filter-btn"
      >
        See all categories
      </button>
    ) : (
      <button
        onClick={() => onNavigate("/auth?mode=register")}
        className="mt-6 inline-block rounded-full px-6 py-2.5 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
        data-testid="marketplace-start-room-btn"
      >
        Start a room
      </button>
    )}
  </div>
);

export default RoomsMarketplacePage;
