import React, { useEffect, useState, useMemo } from "react";
import PopupCloseButton from './PopupCloseButton';
import AccessibleDialog from "@/components/a11y/AccessibleDialog";
import { unlockSprintAudio } from "../lib/sprintChimes";
import { TAB_LABELS } from './dashboard/Header';
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import {
  LiveKitRoom,
  RoomAudioRenderer,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { RoomChrome } from "./SprintRoomModal";
import { RoomPipController } from "./sprintRoom/RoomPipController";
import { RoomControlsProvider } from "./sprintRoom/RoomControlsProvider";
import { RoomRealtimeProvider } from "./sprintRoom/RoomRealtimeProvider";
import { useSprintRoom } from "@/contexts/SprintRoomContext";
import analytics from "@/utils/analytics";
import { useSiteBrand } from "@/context/SiteBrandContext";
import ProFeatureGate from "@/components/ProFeatureGate";
import { getApiErrorMessage, hasProAccess } from "@/lib/planAccess";
import { FULTON_GRACE_BRAND_STYLE } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import { roomThemeProps, roomToastOptions } from "./sprintRoom/roomTheme";

/**
 * RoomJoinPage, public route /join/:roomId?t=share_token
 *
 * Flow:
 *   1) GET /api/scheduled-rooms/public/:roomId?t=...  → room meta + next sessions
 *   2) If authenticated: one-tap "Join the room" → POST /api/scheduled-rooms/join
 *   3) If guest: collect name + email → POST /api/scheduled-rooms/join with guest_*
 *      • First session free per email; subsequent attempts surface a 402 with signup CTA
 *
 * On successful token mint we redirect into the in-app room. For v1 we just
 * deep-link into the existing /app surface; LiveKit client mounting is the
 * next iteration.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const RoomJoinPage = ({ user }) => {
  const { roomId } = useParams();
  const [params] = useSearchParams();
  const shareToken = params.get("t") || "";
  const navigate = useNavigate();
  const siteBrand = useSiteBrand();
  const isFultonGraceExperience = isFultonGraceHost();

  const [room, setRoom] = useState(null);
  const isFultonGraceOrganizationRoom = String(room?.organization_id || "") === "partner_org_fulton_grace";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [signupPrompt, setSignupPrompt] = useState(null);
  const [copied, setCopied] = useState(false);
  const [proGateShown, setProGateShown] = useState(false);

  // Live "now" that ticks every 30s so the countdown to the next session stays
  // fresh without a hard reload. 30s is plenty, the label is minute-grained.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // Copy the current invite URL to the clipboard and flash a brief "Copied" state.
  // Falls back to a toast if the Clipboard API is unavailable.
  const copyInviteLink = async () => {
    if (isFultonGraceOrganizationRoom) return;
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      toast.error("Couldn't copy the link. Copy it from your address bar.");
    }
  };

  const authToken = (typeof window !== "undefined") ? localStorage.getItem("ultradia-token") : null;
  const isAuthed = !!authToken;
  const isPro = hasProAccess(user);

  useEffect(() => {
    const fetchRoom = async () => {
      try {
        const url = `${API_URL}/api/scheduled-rooms/public/${roomId}${shareToken ? `?t=${shareToken}` : ""}`;
        // Private and organization Rooms are only visible to signed-in owners,
        // invitees and members, so the lookup must carry the member's session.
        const token = localStorage.getItem("ultradia-token");
        const r = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          if (r.status === 404 && !shareToken) {
            // Older personal invite links used /join/<code>. Forward a real
            // invite code to its own path instead of showing a missing Room.
            const referral = await fetch(`${API_URL}/api/referral/validate/${encodeURIComponent(roomId)}`).catch(() => null);
            if (referral && (referral.ok || referral.status === 400)) {
              window.location.replace(`/join/referral/${encodeURIComponent(roomId)}`);
              return;
            }
          }
          throw new Error(getApiErrorMessage(err, `Could not load room (${r.status})`));
        }
        const j = await r.json();
        setRoom(j);
      } catch (e) {
        setError(typeof e?.message === "string" ? e.message : "Could not load room.");
      } finally {
        setLoading(false);
      }
    };
    fetchRoom();
  }, [roomId, shareToken]);

  const join = async (asGuest) => {
    if (!asGuest && isAuthed && !isPro) {
      setProGateShown(true);
      return;
    }
    unlockSprintAudio();
    setBusy(true);
    setSignupPrompt(null);
    try {
      const headers = { "Content-Type": "application/json" };
      if (isAuthed) headers.Authorization = `Bearer ${authToken}`;
      const body = {
        scheduled_room_id: roomId,
        share_token: shareToken || undefined,
      };
      if (asGuest) {
        if (!guestName.trim() || !/.+@.+\..+/.test(guestEmail)) {
          throw new Error("Name and a valid email are required.");
        }
        body.guest_name = guestName.trim();
        body.guest_email = guestEmail.trim().toLowerCase();
      }
      const r = await fetch(`${API_URL}/api/scheduled-rooms/join`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        // 402 means free guest session is exhausted, surface signup CTA
        if (r.status === 402) {
          const detail = err.detail || {};
          if (isAuthed && detail?.code === 'pro_required') {
            setProGateShown(true);
            return;
          }
          setSignupPrompt({
            message: getApiErrorMessage({ detail }, "Your free Sprint Room is done. Sign up to keep joining."),
            signup_url: detail.signup_url || `${window.location.origin}/auth?mode=register${guestEmail ? `&email=${encodeURIComponent(guestEmail)}` : ""}`,
          });
          return;
        }
        throw new Error(getApiErrorMessage(err, `Could not join (${r.status})`));
      }
      const j = await r.json();
      setTokenInfo(j);
      toast.success(`Welcome to ${j.room_meta?.name || "the room"}.`, roomToastOptions());
    } catch (e) {
      toast.error(typeof e?.message === "string" ? e.message : "Could not join.");
    } finally {
      setBusy(false);
    }
  };

  // ---- New backend fields (GET /api/scheduled-rooms/public/{id}) ----
  // Consumed DEFENSIVELY: display_name/owner_first_name/participant_count/
  // next_session_starts_at are being added in parallel, so every read falls
  // back to the shape that shipped before them.
  const displayName = room?.display_name || room?.name || "Sprint Room";
  const ownerFirstName = room?.owner_first_name || "";
  const ownerLabel = ownerFirstName || room?.owner_name || "";
  const participantCount = Number.isFinite(room?.participant_count) ? room.participant_count : 0;
  const communityMetadata = Boolean(room?.community_scope || room?.community_schedule === true);
  const communityScope = typeof room?.community_scope === "string"
    ? room.community_scope
    : room?.community_scope?.scope || room?.community_scope?.slug || room?.community_schedule?.scope || "public";
  const stage1Session = (() => {
    try { return JSON.parse(localStorage.getItem('upsprint-stage1-session') || 'null'); } catch { return null; }
  })();
  const currentUserId = String(user?.user_id || user?.id || '');
  const stage1SessionMatchesRoom = Boolean(
    stage1Session?.mode === 'community'
    && String(stage1Session.user_id || '') === currentUserId
    && String(stage1Session.room_id || stage1Session.room?.id || '') === String(roomId)
  );
  const mustStartStage1 = communityMetadata && !stage1SessionMatchesRoom;
  const stage1StartPath = communityScope === 'oneday'
    ? '/oneday'
    : communityScope === 'public'
      ? '/focus'
      : `/group-spaces/${encodeURIComponent(communityScope)}`;
  // An "instant"/always-open room has no scheduled start, treat it as live now.
  // `instant` + `live_now` are authoritative from the backend (live_now mirrors
  // the exact join-gate window resolution); older shapes fall back heuristically.
  const isInstant = room?.instant === true || room?.live_now === true
    || room?.timed === false || room?.is_open === true;
  // The next start: prefer the explicit field, else the first of next_occurrences.
  const nextStartIso = room?.next_session_starts_at
    || (Array.isArray(room?.next_occurrences) ? room.next_occurrences[0] : null);

  // Build the live countdown label from `now` (ticking) and the next start.
  //   • instant/open room  → "Live now, join any time"
  //   • within 60s / past  → "Starting now"
  //   • otherwise          → "Starts in 42 min" (or hours/days for far-off)
  const countdown = (() => {
    if (isInstant || !nextStartIso) {
      return { primary: isInstant ? "Live now. Join any time." : "", live: isInstant };
    }
    const startMs = new Date(nextStartIso).getTime();
    if (Number.isNaN(startMs)) return { primary: "", live: false };
    const diff = startMs - now;
    if (diff <= 60000) return { primary: "Starting now", live: true };
    const mins = Math.round(diff / 60000);
    if (mins < 60) return { primary: `Starts in ${mins} min`, live: false };
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
      const rem = mins % 60;
      return { primary: rem ? `Starts in ${hours} hr ${rem} min` : `Starts in ${hours} hr`, live: false };
    }
    const days = Math.round(hours / 24);
    return { primary: `Starts in ${days} day${days === 1 ? "" : "s"}`, live: false };
  })();

  // 2-click rule: a Room card in the app links here with ?enter=1, which joins
  // a live room right away for signed-in Pro members (no second Join click).
  const autoEnterRef = React.useRef(false);
  const autoEnter = params.get("enter") === "1";
  useEffect(() => {
    if (!autoEnter || autoEnterRef.current || loading || !room || tokenInfo) return;
    if (!isAuthed || !isPro || mustStartStage1 || !countdown.live) return;
    autoEnterRef.current = true;
    join(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEnter, loading, room, tokenInfo, isAuthed, isPro, mustStartStage1, countdown.live]);

  // Secondary localized date/time line under the countdown.
  const nextStartLabel = nextStartIso && !isInstant
    ? new Date(nextStartIso).toLocaleString(undefined, {
        weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      })
    : "";

  if (loading) {
    return (
      <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] flex items-center justify-center font-body" style={isFultonGraceExperience ? FULTON_GRACE_BRAND_STYLE : undefined}>
        <div className="text-center text-sm text-[var(--text-secondary)]">
          <img src={siteBrand.logo} alt={`${siteBrand.displayName} logo`} className="mx-auto mb-4 h-12 w-auto max-w-48 object-contain" />
          Loading the room…
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] flex items-center justify-center p-6 font-body" style={isFultonGraceExperience ? FULTON_GRACE_BRAND_STYLE : undefined}>
        <div className="max-w-md rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-8 shadow-[var(--shadow-md)] text-center">
          <img src={siteBrand.logo} alt={`${siteBrand.displayName} logo`} className="h-12 w-auto max-w-48 object-contain mx-auto mb-5" />
          <p className="text-[10px] tracking-[0.2em] font-semibold text-[#B4503C]">ROOM UNAVAILABLE</p>
          <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mt-2">{!isAuthed && !shareToken ? "Sign in to open this Room" : error}</h1>
          {!isAuthed && !shareToken && (
            <>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">Private Rooms open for the person who made them and the people they invited.</p>
              <button
                onClick={() => navigate(`/auth?mode=login&redirect=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`)}
                className="mt-6 block w-full rounded-full px-5 py-2 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors"
                data-testid="room-join-sign-in-required"
              >Sign in</button>
            </>
          )}
          <button onClick={() => navigate("/")} className="mt-6 rounded-full px-5 py-2 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors">Back to {siteBrand.displayName}</button>
        </div>
      </div>
    );
  }

  return (
      <div className="theme-app-warm relative min-h-screen bg-[var(--bg-primary)] text-[var(--ink)] flex items-center justify-center p-4 font-body" style={isFultonGraceExperience ? FULTON_GRACE_BRAND_STYLE : undefined}>
      <button
        onClick={() => navigate(isAuthed ? "/focus" : "/")}
        className="absolute top-5 left-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-app-action hover:bg-[var(--section-tint)] transition-colors"
        data-testid="room-join-back-btn"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
        </svg>
        {isAuthed ? `Back to ${TAB_LABELS.Focus}` : `Back to ${siteBrand.displayName}`}
      </button>
      <div className="w-full max-w-xl rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-[var(--shadow-lg)] overflow-hidden" data-testid="room-join-page">
        <div className="px-7 pt-7 pb-5 border-b border-[var(--border-light)] bg-[var(--surface)]">
          <img src={siteBrand.logo} alt={`${siteBrand.displayName} logo`} className="h-10 w-auto max-w-48 object-contain mb-4" />
          <p className="text-sm font-medium text-[var(--ink-2)]">Sprint Room</p>
          <h1 className="text-3xl font-display font-semibold text-[var(--ink)] mt-2">
            {displayName}
          </h1>
          {ownerLabel && <p className="text-sm text-[var(--text-secondary)] mt-2">Hosted by {ownerLabel}</p>}
          {room.description && <p className="text-sm text-[var(--text-secondary)] mt-3">{room.description}</p>}
        </div>

        <div className="px-7 py-6 space-y-5">
          {(countdown.primary || nextStartLabel) && (
            <div data-testid="room-join-countdown">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-app-action mb-2">
                {countdown.live ? "Live" : "Next Sprint"}
              </p>
              {countdown.primary && (
                <p className="flex items-center gap-2 text-lg font-semibold text-[var(--ink)] tabular-nums">
                  {countdown.live && <span className="inline-flex h-2 w-2 rounded-full bg-[var(--status-success)]" />}
                  {countdown.primary}
                </p>
              )}
              {nextStartLabel && (
                <p className="text-sm text-[var(--text-secondary)] tabular-nums mt-0.5">{nextStartLabel}</p>
              )}
            </div>
          )}

          {/* Participants preview, always shown while the join CTA is up, even at
              zero, so a first arrival understands they're early, not alone. */}
          {!tokenInfo && !signupPrompt && (
            <p className="text-sm text-[var(--text-secondary)]" data-testid="room-join-participants">
              <span className="font-semibold text-[var(--ink)]">You + {participantCount}</span> · waiting for others
            </p>
          )}

          {tokenInfo ? (
            <JoinedView
              tokenInfo={tokenInfo}
              roomId={roomId}
            userId={user?.user_id || user?.id || ''}
              joinUrl={typeof window !== "undefined" ? (window.location.pathname + window.location.search) : `/join/${roomId}`}
              isAuthed={isAuthed}
              onLeave={() => setTokenInfo(null)}
            />
          ) : signupPrompt ? (
            <SignupPrompt prompt={signupPrompt} />
          ) : mustStartStage1 ? (
            <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-5" data-testid="room-stage1-required">
              <p className="font-semibold text-[var(--ink)]">Start your Sprint from Today</p>
              <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">Set your intention first. Your room will be ready when you return here.</p>
              <button type="button" onClick={() => navigate(stage1StartPath)} className="mt-4 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)]">
                Open Today
              </button>
            </div>
          ) : isAuthed ? (
            <div className="space-y-3">
              {!isPro && <ProFeatureGate user={user} feature="joining Sprint Rooms" />}
              {proGateShown && !isPro && (
                <p className="text-sm text-[var(--text-secondary)]" role="status" data-testid="room-join-pro-status">
                  {isFultonGraceOrganizationRoom
                    ? "Joining this Fulton Grace room requires Pro."
                    : "Joining a shared room requires Pro. This room’s public details remain available here."}
                </p>
              )}
              <div className="flex flex-col sm:flex-row gap-3">
                {isPro && <button
                    onClick={() => join(false)}
                    disabled={busy}
                    className="flex-1 rounded-full px-6 py-3.5 text-base font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors disabled:opacity-60"
                    data-testid="room-join-authed-btn"
                  >
                    {busy ? "Joining…" : "Join the room"}
                  </button>}
                {!isFultonGraceOrganizationRoom && <button
                  onClick={copyInviteLink}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-semibold bg-[var(--surface)] border-2 border-app-action text-[var(--ink)] hover:bg-[var(--accent-dim)] transition-colors"
                  data-testid="room-join-copy-link"
                >
                  {copied ? (
                    <>
                      <svg className="w-4 h-4 text-[#5E7A5B]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 011.4-1.4l3.3 3.29 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" />
                      </svg>
                      Copied
                    </>
                  ) : "Copy invite link"}
                </button>}
              </div>
            </div>
          ) : isFultonGraceOrganizationRoom ? (
            <div className="rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4 text-sm text-[var(--ink)]">
              <p className="font-semibold">This room is for Fulton Grace members.</p>
              <button
                type="button"
                onClick={() => navigate(`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)}
                className="mt-3 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)]"
                data-testid="room-join-fg-sign-in"
              >
                Sign in to continue
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--section-tint)] border border-[var(--border-light)] p-4 text-sm text-[var(--ink)]">
                <strong className="block mb-1">First sprint is on us.</strong>
                Drop in once as a guest. After the bell, we'll ask you to sign up to keep joining.
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-app-action mb-2">Your name</label>
                  <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Alice Chen" className="w-full px-3 py-2.5 text-sm border border-[var(--border-light)] rounded-xl bg-[var(--surface)] focus:border-app-action focus:ring-4 focus:ring-[var(--accent-dim)] outline-none" data-testid="room-join-guest-name" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.14em] text-app-action mb-2">Your email</label>
                  <input value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder="alice@example.com" type="email" className="w-full px-3 py-2.5 text-sm border border-[var(--border-light)] rounded-xl bg-[var(--surface)] focus:border-app-action focus:ring-4 focus:ring-[var(--accent-dim)] outline-none" data-testid="room-join-guest-email" />
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => join(true)}
                  disabled={busy}
                  className="flex-1 rounded-full px-6 py-3.5 text-base font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors disabled:opacity-60"
                  data-testid="room-join-guest-btn"
                >
                  {busy ? "Joining…" : "Join the room"}
                </button>
                {!isFultonGraceOrganizationRoom && <button
                  onClick={copyInviteLink}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-base font-semibold bg-[var(--surface)] border-2 border-app-action text-[var(--ink)] hover:bg-[var(--accent-dim)] transition-colors"
                  data-testid="room-join-copy-link-guest"
                >
                  {copied ? (
                    <>
                      <svg className="w-4 h-4 text-[#5E7A5B]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 011.4-1.4l3.3 3.29 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" />
                      </svg>
                      Copied
                    </>
                  ) : "Copy invite link"}
                </button>}
              </div>
              <p className="text-xs text-center text-[var(--text-secondary)]">
                Already on {siteBrand.displayName}?{" "}
                <button onClick={() => navigate(`/auth?mode=login&next=${encodeURIComponent(window.location.pathname + window.location.search)}`)} className="text-app-action underline hover:text-[var(--app-action-hover)]">Sign in</button>
              </p>
            </div>
          )}

          {/* Trust line + About Upsprint, shown while the join CTA is visible (guests
              especially). Merged into one block so the "no signup required" promise
              isn't repeated. Hidden once the visitor has a token/prompt/is live. */}
          {!tokenInfo && !signupPrompt && !isFultonGraceOrganizationRoom && (
            <div className="pt-1 space-y-3" data-testid="room-join-about">
              <p className="text-sm text-[var(--ink)] leading-[1.55]">
                {siteBrand.displayName} runs coworking sprints on the ultradian rhythm. Anyone with the link
                can join, no signup, no camera, mics muted during focus.{" "}
                <button
                  onClick={() => navigate("/")}
                  className="text-app-action font-medium hover:underline whitespace-nowrap"
                  data-testid="room-join-about-link"
                >
                  About →
                </button>
              </p>
            </div>
          )}
        </div>

        <div className="px-7 py-3 border-t border-[var(--border-light)] bg-[var(--surface)]">
          <p className="text-xs italic text-[var(--text-secondary)] text-center">Mics muted during focus. Cameras optional. Recap recordings are announced.</p>
        </div>
      </div>
    </div>
  );
};

const JoinedView = ({ tokenInfo, roomId, userId, joinUrl, isAuthed, onLeave }) => {
  const isFultonGraceOrganizationRoom = String(tokenInfo?.organization_id || "") === "partner_org_fulton_grace";
  const navigate = useNavigate();
  // 2-click rule: joining goes straight into the room. There is no separate
  // "how do you want to show up" screen; camera starts OFF so joining is
  // low-stakes, and the room toolbar turns it on in one tap.
  const step = "live";
  const media = "audio";
  useEffect(() => {
    unlockSprintAudio();
    analytics.roomJoined({
      room_name: tokenInfo.room_meta?.name || 'Sprint Room',
      room_type: tokenInfo.timed !== false ? 'timed' : 'open',
    });
    analytics.activated({ method: 'room_joined' });
    // Once per joined token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenInfo.token]);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [phaseNow, setPhaseNow] = useState(Date.now());
  useEffect(() => {
    const tick = () => setPhaseNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const [exitBusy, setExitBusy] = useState(false);

  // Bridge into the app-wide room session owner so the persistent dock appears
  // when a LOGGED-IN member navigates away from /join (or hits Minimize). Guests
  // (no token) intentionally stay purely local, no dock, no cross-route session.
  const {
    registerExternalRoom,
    minimizeExternalRoom,
    leaveExternalRoom,
    endExternalRoom,
  } = useSprintRoom();

  // True once we've handed off to a real leave/end (so unmount doesn't re-arm
  // the dock for a room the member deliberately walked out of).
  const exitedRef = React.useRef(false);

  // Untimed rooms have no sprint clock, they're always "open" coworking rooms.
  const isTimed = tokenInfo.timed !== false;

  // Compute current sprint phase from session window. The room is "focus" until
  // the bell, then "break" until session_end. Mics lock during focus, unlock on
  // break. Matches the SprintRoomModal contract. For untimed ("open") rooms we
  // skip all of this: phase stays "open", which RoomChrome renders with no
  // countdown (and never auto-transitions).
  const { phase, focusEndsAt, breakEndsAt } = useMemo(() => {
    if (!isTimed) {
      return { phase: "open", focusEndsAt: null, breakEndsAt: null };
    }
    const start = new Date(tokenInfo.session_start).getTime();
    const end = new Date(tokenInfo.session_end).getTime();
    const total = end - start;
    // 75/15 split for 90-min sprints. Generalize as 5/6 focus, 1/6 break.
    const focusEnd = tokenInfo.focus_ends_at
      ? new Date(tokenInfo.focus_ends_at).getTime()
      : start + Math.floor(total * (75 / 90));
    const ph = phaseNow < focusEnd ? "focus" : "break";
    return {
      phase: ph,
      focusEndsAt: new Date(focusEnd).toISOString(),
      breakEndsAt: new Date(end).toISOString(),
    };
  }, [isTimed, tokenInfo.session_start, tokenInfo.session_end, tokenInfo.focus_ends_at, phaseNow]);

  const roomName = tokenInfo.room_meta?.name || "Sprint Room";
  const isOwner = !!tokenInfo.is_owner;
  // Prefer the id the backend echoed on the token; fall back to the route param.
  const activeRoomId = tokenInfo.scheduled_room_id || roomId;
  const canBridge = isAuthed && !tokenInfo.is_guest && !!activeRoomId;

  // Register / refresh the app-wide external session while we're live so the
  // dock can take over when the member leaves /join. Refreshes phase + timers as
  // they tick over so a minimized dock shows the right countdown.
  useEffect(() => {
    if (step !== "live" || !canBridge) return;
    registerExternalRoom({
      roomId: activeRoomId,
      roomName,
      url: joinUrl,
      phase,
      focusEndsAt,
      breakEndsAt,
      isOwner,
      minimized: false,
    });
  }, [step, canBridge, activeRoomId, roomName, joinUrl, phase, focusEndsAt, breakEndsAt, isOwner, registerExternalRoom]);

  // On unmount WHILE LIVE without an explicit exit (member navigated away, e.g.
  // clicked a nav link), flip the session to minimized so the persistent dock
  // takes over rather than silently dropping the room. If the member actually
  // left/ended (exitedRef), the session was already cleared, don't re-arm it.
  useEffect(() => {
    if (step !== "live" || !canBridge) return undefined;
    return () => {
      if (!exitedRef.current) minimizeExternalRoom();
    };
  }, [step, canBridge, minimizeExternalRoom]);

  // Explicit leave from the live chrome: best-effort /leave via the context
  // (clears the session + scheduledRoomId), then tear down the local LiveKit view.
  const handleLeave = async () => {
    setExitBusy(true);
    try {
      if (canBridge) {
        exitedRef.current = true;
        await leaveExternalRoom();
      }
    } finally {
      setExitBusy(false);
      onLeave();
    }
  };

  // Owner "End for everyone": owner-only /end (falls back to leave on 403/network
  // inside the context), then tear down the local view.
  const handleEnd = async () => {
    setExitBusy(true);
    try {
      if (canBridge) {
        exitedRef.current = true;
        await endExternalRoom();
      }
    } finally {
      setExitBusy(false);
      onLeave();
    }
  };

  // The chrome's X routes here: bridged members get the End/Leave confirm; guests
  // (no bridge) just leave immediately as before.
  const requestExit = () => {
    if (canBridge) setLeaveConfirm(true);
    else onLeave();
  };

  // Minimize: keep the room running, drop to the dock, and route the member back
  // to Focus. Only offered to bridged members (guests just leave).
  const handleMinimize = () => {
    if (!canBridge) { onLeave(); return; }
    minimizeExternalRoom();
    navigate("/focus");
  };

  // Full-screen LiveKit room (in-app, not a new tab).
  return (
    <div {...roomThemeProps()} className="sprint-room-theme fixed inset-0 z-50 bg-[var(--canvas)]" data-testid="room-join-livekit">
      <LiveKitRoom
        token={tokenInfo.token}
        serverUrl={tokenInfo.server_url}
        connect={true}
        audio={phase === "break"}
        video={media === "video"}
        data-lk-theme="default"
        onDisconnected={canBridge ? handleLeave : onLeave}
        style={{ height: "100vh" }}
      >
        <RoomAudioRenderer />
        {/* Controls (mic/cam/break/share/hand) live OUTSIDE RoomChrome so the
            same provider backs the deep-link stage as the in-app embedded one. */}
        <RoomControlsProvider phase={phase} media={media} roomId={roomId} ritualToken={tokenInfo.ritual_token}>
          <RoomRealtimeProvider roomName={tokenInfo.room_name} roomLabel={roomName}>
          <RoomPipController
            roomProps={{
              phase,
              sprintSlot: 1,
              roomKind: "live",
              roomTitle: roomName,
              focusEndsAt,
              breakEndsAt,
            }}
            onLeave={requestExit}
          >
            <RoomChrome
              isDarkMode={false}
              phase={phase}
              media={media}
              sprintSlot={1}
              focusEndsAt={focusEndsAt}
              breakEndsAt={breakEndsAt}
              onLeave={requestExit}
              onMinimize={canBridge ? handleMinimize : undefined}
              roomTitle={roomName}
              roomId={roomId}
              userId={userId}
              ritualToken={tokenInfo.ritual_token}
              inviteUrl={isFultonGraceOrganizationRoom ? "" : typeof window !== "undefined" ? window.location.href : ""}
              memberOnlyRoom={isFultonGraceOrganizationRoom}
            />
          </RoomPipController>
          </RoomRealtimeProvider>
        </RoomControlsProvider>
      </LiveKitRoom>

      {/* Leave / End confirm, bridged members only. Mirrors the dock's confirm
          so the X never bails instantly, and hits the same real endpoints. */}
      {leaveConfirm && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setLeaveConfirm(false); }}
          title="Leave or end this room"
          description={`Choose whether to leave ${roomName}, end it for everyone, or stay.`}
          overlayClassName="sprint-room-theme absolute inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          className="relative w-full max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-[var(--ink)] shadow-[0_10px_34px_-8px_rgba(0,0,0,0.55)]"
          overlayTestId="room-join-leave-confirm"
          dismissOnOutside={false}
        >
            <PopupCloseButton onClose={() => setLeaveConfirm(false)} label="Stay in the Room" className="text-[var(--ink)] hover:bg-[var(--section-tint)]" />
            <p className="pr-12 text-[13px] font-semibold leading-snug text-[var(--ink)]">Leaving {roomName}?</p>
            <div className="mt-3 space-y-2">
              {isOwner && (
                <button
                  type="button"
                  onClick={handleEnd}
                  disabled={exitBusy}
                  aria-label="End room for everyone"
                  data-testid="room-join-end"
                  className="w-full rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-[var(--error)] hover:bg-[var(--section-tint)] transition-colors disabled:opacity-50"
                >
                  End room for everyone?
                  <span className="block text-[11px] font-normal text-[var(--ink-2)]">Closes it for every participant.</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLeave}
                disabled={exitBusy}
                aria-label="Leave the room but keep it open"
                data-testid="room-join-leave"
                className="w-full rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors disabled:opacity-50"
              >
                Leave, keep it open?
                <span className="block text-[11px] font-normal text-[var(--ink-2)]">Others stay in. You can rejoin.</span>
              </button>
              <button
                type="button"
                onClick={() => setLeaveConfirm(false)}
                disabled={exitBusy}
                aria-label="Cancel and stay in the room"
                data-testid="room-join-leave-cancel"
                className="mt-0.5 w-full rounded-lg px-3 py-1.5 text-[12px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors disabled:opacity-50"
              >
                Never mind
              </button>
            </div>
        </AccessibleDialog>
      )}
    </div>
  );
};

const SignupPrompt = ({ prompt }) => (
  <div className="text-center" data-testid="room-join-signup-prompt">
    <p className="text-[10px] tracking-[0.2em] font-semibold text-[var(--status-error)]">FREE TRIAL DONE</p>
    <h3 className="text-xl font-display font-semibold text-[var(--ink)] mt-2">{prompt.message}</h3>
    <a href={prompt.signup_url} className="inline-block mt-5 rounded-full px-6 py-3 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors">
      Sign up to keep joining
    </a>
  </div>
);

export default RoomJoinPage;
