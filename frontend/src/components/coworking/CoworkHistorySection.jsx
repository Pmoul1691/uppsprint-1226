import React, { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { History, UserPlus, Check, ArrowRight } from "lucide-react";

/**
 * CoworkHistorySection, "People you've worked alongside".
 *
 * Shows the member's live-room sessions from the last 30 days with the people
 * whose joins overlapped theirs (same room, same 90-minute window), plus a
 * consent-first "Cowork again" request flow:
 *
 *   Cowork again → they get an email → they accept → both get a link back to
 *   the room where they met.
 *
 * Renders nothing at all until there is something real to show (a session
 * with other people in it, or a pending/matched request).
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-action)] focus-visible:ring-offset-2";

const CoworkHistorySection = ({ isDarkMode }) => {
  const [sessions, setSessions] = useState(null);
  const [requests, setRequests] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const load = useCallback(async () => {
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [h, r] = await Promise.all([
        fetch(`${API_URL}/api/cowork/history`, { headers }),
        fetch(`${API_URL}/api/cowork/requests`, { headers }),
      ]);
      if (h.ok) setSessions((await h.json()).sessions || []);
      if (r.ok) setRequests(await r.json());
    } catch {
      /* silent, this section is additive, never block the page */
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  // Deep-link support: /coworking#cowork-history scrolls here once loaded.
  // Retried after a beat because content above (rooms grid) settles late and
  // shifts the layout under a single early scroll.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#cowork-history") return;
    if (sessions === null && requests === null) return;
    const scroll = () =>
      document.getElementById("cowork-history")?.scrollIntoView({ block: "start" });
    scroll();
    const timers = [700, 1500, 3000, 5000].map((ms) => setTimeout(scroll, ms));
    return () => timers.forEach(clearTimeout);
  }, [sessions, requests]);

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const border = isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]";
  const cardBg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";
  // Secondary actions are black in light mode; red is reserved for the page primary.
  const solidBtn = isDarkMode
    ? "bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]"
    : "bg-[var(--ink)] hover:bg-[#2A2A36] text-white";

  const sendRequest = async (person, session) => {
    setBusyId(person.user_id);
    try {
      const res = await fetch(`${API_URL}/api/cowork/requests`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ to_user_id: person.user_id, session_id: session.session_id }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(j.detail || "Couldn't send the request. Please try again.");
        return;
      }
      if (j.note === "matched") {
        toast.success(`It's a match. ${firstName(person.name)} already asked you. Check your email.`);
      } else if (j.note === "already_matched") {
        toast.success(`You and ${firstName(person.name)} are already matched.`);
      } else {
        toast.success(`Request sent. ${firstName(person.name)} will get an email.`);
      }
      load();
    } finally {
      setBusyId(null);
    }
  };

  const respond = async (req, accept) => {
    setBusyId(req.request_id);
    try {
      const res = await fetch(`${API_URL}/api/cowork/requests/${req.request_id}/respond`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ accept }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(j.detail || "Couldn't respond to the request.");
        return;
      }
      if (accept) {
        toast.success("Accepted. You've both been emailed a link back to the room.");
      } else {
        toast("Declined quietly. They won't be notified.");
      }
      load();
    } finally {
      setBusyId(null);
    }
  };

  const incoming = requests?.incoming || [];
  const matches = requests?.matches || [];
  const withPeople = (sessions || []).filter((s) => (s.people || []).length > 0);

  if (incoming.length === 0 && matches.length === 0 && withPeople.length === 0) return null;

  const visible = showAll ? withPeople : withPeople.slice(0, 4);

  return (
    <section id="cowork-history" className="mb-12 scroll-mt-24" data-testid="cowork-history-section">
      <div className="flex items-center gap-2 mb-1">
        <History className="h-4 w-4 text-app-action" aria-hidden="true" />
        <p className="text-xs tracking-[0.12em] uppercase font-semibold text-app-action">
          COWORK AGAIN
        </p>
      </div>
      <h2 className={`font-heading text-[22px] font-semibold tracking-[-0.02em] ${textPrimary} mb-1`}>People you've worked alongside</h2>
      <p className={`text-sm ${textSecondary} mb-5`}>
        Your room sessions from the last 30 days. Send a request to cowork again, if they accept,
        you'll both get a link back to the room where you met.
      </p>

      {/* Incoming requests, always on top, they're actionable. */}
      {incoming.length > 0 && (
        <div className="space-y-2 mb-5" data-testid="cowork-incoming-requests">
          {incoming.map((req) => (
            <div
              key={req.request_id}
              className={`flex flex-wrap items-center gap-3 rounded-2xl border ${border} ${cardBg} px-4 py-3`}
              data-testid={`cowork-request-incoming-${req.request_id}`}
            >
              <Avatar name={req.person?.name} picture={req.person?.picture} size={36} />
              <div className="flex-1 min-w-0">
                <p className={`text-sm ${textPrimary}`}>
                  <span className="font-semibold">{req.person?.name}</span> wants to cowork with you again
                </p>
                <p className={`text-xs ${textSecondary} truncate`}>
                  {req.person?.occupation ? `${req.person.occupation} · ` : ""}
                  {req.room_name}{req.session_at ? ` · ${shortDate(req.session_at)}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => respond(req, true)}
                  disabled={busyId === req.request_id}
                  className={`rounded-full ${solidBtn} px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${FOCUS_RING}`}
                  data-testid={`cowork-accept-${req.request_id}`}
                >
                  Accept
                </button>
                <button
                  onClick={() => respond(req, false)}
                  disabled={busyId === req.request_id}
                  className={`rounded-full border ${isDarkMode ? "border-neutral-800 text-neutral-400 hover:bg-neutral-900" : "border-[#DCDCE4] bg-[var(--surface)] text-[var(--ink)] hover:bg-[#F6F6F9]"} px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${FOCUS_RING}`}
                  data-testid={`cowork-decline-${req.request_id}`}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Matches, both said yes; the room link is the payoff. */}
      {matches.length > 0 && (
        <div className="space-y-2 mb-5" data-testid="cowork-matches">
          {matches.map((m) => (
            <div
              key={m.request_id}
              className={`flex flex-wrap items-center gap-3 rounded-2xl border ${border} ${cardBg} px-4 py-3`}
            >
              <Avatar name={m.person?.name} picture={m.person?.picture} size={36} />
              <div className="flex-1 min-w-0">
                <p className={`text-sm ${textPrimary}`}>
                  <span className="font-semibold">{m.person?.name}</span>
                  <span className={textSecondary}>, you're both in</span>
                </p>
                <p className={`text-xs ${textSecondary} truncate`}>
                  {m.room_name} is always open. Drop in and say hi.
                </p>
              </div>
              <a
                href={`/coworking?room=${encodeURIComponent(m.room_key || "")}`}
                className={`inline-flex items-center gap-1.5 rounded-full ${solidBtn} px-4 py-1.5 text-xs font-semibold transition-colors ${FOCUS_RING}`}
                data-testid={`cowork-join-match-${m.request_id}`}
              >
                Go to {m.room_name} <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          ))}
        </div>
      )}

      {/* Session history */}
      {visible.length > 0 && (
        <div className="space-y-3">
          {visible.map((s) => (
            <div
              key={s.session_id}
              className={`rounded-2xl border ${border} ${cardBg} px-4 py-3.5`}
              data-testid={`cowork-session-${s.session_id}`}
            >
              <div className="flex items-baseline justify-between gap-3 flex-wrap mb-2.5">
                <p className={`text-sm font-semibold ${textPrimary}`}>{s.room_name}</p>
                <p className={`text-xs ${textSecondary}`}>{sessionWhen(s.started_at)}</p>
              </div>
              <div className="space-y-2">
                {s.people.map((p) => (
                  <div key={p.user_id} className="flex items-center gap-3">
                    <Avatar name={p.name} picture={p.picture} size={32} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${textPrimary} truncate`}>
                        <span className="font-medium">{p.name}</span>
                        {p.occupation ? <span className={`${textSecondary}`}> · {p.occupation}</span> : null}
                      </p>
                      {p.commitments?.length > 0 && (
                        <p className={`text-xs ${textSecondary} truncate`}>
                          Was working on: {p.commitments.join(" · ")}
                        </p>
                      )}
                    </div>
                    <PersonAction
                      person={p}
                      session={s}
                      busy={busyId === p.user_id}
                      onRequest={() => sendRequest(p, s)}
                      isDarkMode={isDarkMode}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
          {withPeople.length > 4 && !showAll && (
            <button
              onClick={() => setShowAll(true)}
              className="text-xs font-semibold text-app-action hover:underline"
              data-testid="cowork-history-show-all"
            >
              Show all {withPeople.length} sessions
            </button>
          )}
        </div>
      )}
    </section>
  );
};

const PersonAction = ({ person, session, busy, onRequest, isDarkMode }) => {
  const status = person.request_status || "none";
  if (status === "accepted") {
    return (
      <a
        href={`/coworking?room=${encodeURIComponent(session.room_key || "")}`}
        className="inline-flex items-center gap-1 rounded-full border border-app-action/50 text-app-action px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
        data-testid={`cowork-matched-${person.user_id}`}
      >
        <Check className="h-3.5 w-3.5" /> Matched
      </a>
    );
  }
  if (status === "outgoing_pending") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${isDarkMode ? "text-neutral-500 border border-neutral-800" : "text-[var(--text-secondary)] border border-[var(--border-light)]"}`}
        data-testid={`cowork-requested-${person.user_id}`}
      >
        <Check className="h-3.5 w-3.5" /> Requested
      </span>
    );
  }
  // 'none' and 'incoming_pending' both send: the backend turns a request at a
  // pending counterpart into an instant match.
  return (
    <button
      onClick={onRequest}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 rounded-full ${isDarkMode ? "bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]" : "bg-[var(--ink)] hover:bg-[#2A2A36] text-white"} px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${FOCUS_RING}`}
      data-testid={`cowork-request-${person.user_id}`}
    >
      <UserPlus className="h-3.5 w-3.5" />
      {status === "incoming_pending" ? "Accept request" : "Cowork again"}
    </button>
  );
};

const Avatar = ({ name, picture, size = 32 }) => {
  const initial = (name || "?").charAt(0).toUpperCase();
  if (picture) {
    return (
      <img
        src={picture}
        alt={name || "Member"}
        width={size}
        height={size}
        className="rounded-full object-cover flex-shrink-0"
        style={{ width: size, height: size }}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span
      className="rounded-full bg-app-action/15 text-app-action font-semibold flex items-center justify-center flex-shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initial}
    </span>
  );
};

const firstName = (name) => (name || "They").split(" ")[0];

const shortDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
};

const sessionWhen = (iso) => {
  try {
    const d = new Date(iso);
    return `${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
  } catch {
    return "";
  }
};

export default CoworkHistorySection;
