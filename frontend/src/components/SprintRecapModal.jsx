import React, { useEffect, useMemo, useState } from "react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";
import { toast } from '@/lib/toast';
import { usePromptSlot, usePromptQueue } from '@/context/promptQueueSlots';

/**
 * Sprint Recap, the social-completion loop fired at the end of every sprint.
 *
 * Two surfaces share this file:
 *  1. <SprintRecapModal>, full-screen modal auto-shown once per recap.
 *  2. <SprintRecapInline>, inline card for the Coworking "Live Now" empty
 *                              state when a sprint just wrapped.
 *  3. <SprintRecapWatcher>, polls /api/coworking/overview and decides when
 *                              to surface the modal app-wide. Mount once on
 *                              the authenticated shell.
 *
 * Dismissal is per-user, per-recap (date + sprint_slot), persisted in
 * localStorage so a tab refresh doesn't re-pop the same modal.
 */

const REACTION_META = [
  { key: "fire",   emoji: "🔥", aria: "On fire" },
  { key: "target", emoji: "🎯", aria: "On target" },
  { key: "muscle", emoji: "💪", aria: "Strong work" },
];

const API_URL = process.env.REACT_APP_BACKEND_URL;
const DISMISS_PREFIX = "ultradia.recap.dismissed.";

const isDismissed = (recapKey) => {
  if (!recapKey || typeof window === "undefined") return false;
  return localStorage.getItem(DISMISS_PREFIX + recapKey) === "1";
};
const markDismissed = (recapKey) => {
  if (!recapKey || typeof window === "undefined") return;
  localStorage.setItem(DISMISS_PREFIX + recapKey, "1");
};

const authHeader = () => {
  const t = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
  return t ? { Authorization: `Bearer ${t}` } : {};
};

/* ------------------------------------------------------------------ */
/* Streak pill (shared by modal + inline)                              */
/* ------------------------------------------------------------------ */
const StreakPill = ({ streak }) => {
  if (!streak) return null;
  const current = streak.current || 0;
  // Show the pill the instant the user has ANY streak data. If they haven't
  // reacted today and current >= 1, mark "1 tap away" to motivate.
  if (current === 0 && !streak.already_reacted_today) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-app-action bg-app-action/15 border border-app-action/30 rounded-full px-3 py-1"
        data-testid="recap-streak-pill"
      >
        Start a streak
      </span>
    );
  }
  const isMilestone = current === 3 || current === 7 || current === 14 || current === 30 || (current > 0 && current % 30 === 0);
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] rounded-full px-3 py-1 ${
        isMilestone
          ? "text-[var(--app-on-action)] bg-app-action border border-app-action"
          : "text-app-action bg-app-action/15 border border-app-action/30"
      }`}
      data-testid="recap-streak-pill"
      title={streak.longest ? `Longest: ${streak.longest}` : undefined}
    >
      <span aria-hidden>🔥</span>
      <span>{current}-day react streak</span>
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Reaction row (shared)                                              */
/* ------------------------------------------------------------------ */
const RecapItemRow = ({ item, onStreakUpdate }) => {
  const [counts, setCounts] = useState(item.reaction_counts || {});
  const [mine, setMine] = useState(new Set(item.my_reactions || []));
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    setCounts(item.reaction_counts || {});
    setMine(new Set(item.my_reactions || []));
  }, [item.id, item.reaction_counts, item.my_reactions]);

  const tap = async (reaction) => {
    if (busy) return;
    setBusy(reaction);
    const nextMine = new Set(mine);
    const nextCounts = { ...counts };
    if (nextMine.has(reaction)) {
      nextMine.delete(reaction);
      nextCounts[reaction] = Math.max(0, (nextCounts[reaction] || 1) - 1);
    } else {
      nextMine.add(reaction);
      nextCounts[reaction] = (nextCounts[reaction] || 0) + 1;
    }
    setMine(nextMine);
    setCounts(nextCounts);
    try {
      const r = await fetch(`${API_URL}/api/commitments/${item.id}/react`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ reaction }),
      });
      if (!r.ok) throw new Error("react failed");
      const j = await r.json();
      setCounts(j.counts || {});
      setMine(new Set(j.my_reactions || []));
      if (j.streak && typeof onStreakUpdate === "function") onStreakUpdate(j.streak);
    } catch (e) {
      toast.error("Could not react.");
      setCounts(item.reaction_counts || {});
      setMine(new Set(item.my_reactions || []));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="flex items-start gap-3 p-3 rounded-xl bg-[var(--surface)] border border-[var(--border-light)] hover:border-app-action/60 transition-colors"
      data-testid={`recap-item-${item.id}`}
    >
      <div className="h-9 w-9 rounded-full bg-app-action/15 ring-1 ring-app-action/30 flex items-center justify-center text-app-action text-sm font-bold shrink-0">
        {(item.name || "?").charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm">
          <span className="font-semibold text-neutral-900">{item.name}</span>{" "}
          <span className="text-neutral-500">closed</span>
        </p>
        <p className="text-sm text-neutral-800 truncate">{item.title}</p>
      </div>
      <div className="flex gap-1.5 shrink-0">
        {REACTION_META.map((r) => {
          const c = counts[r.key] || 0;
          const isMine = mine.has(r.key);
          return (
            <button
              key={r.key}
              onClick={() => tap(r.key)}
              disabled={busy === r.key}
              className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs transition-colors ${
                isMine
                  ? "bg-app-action/15 ring-1 ring-app-action/40 text-[var(--ink)]"
                  : "bg-[var(--surface)] border border-[var(--border-light)] text-[var(--text-secondary)] hover:border-app-action/60"
              } ${busy === r.key ? "opacity-60" : ""}`}
              aria-label={r.aria}
              data-testid={`recap-react-${item.id}-${r.key}`}
            >
              <span>{r.emoji}</span>
              {c > 0 && <span className="tabular-nums">{c}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Inline card (Coworking Live Now empty state replacement)            */
/* ------------------------------------------------------------------ */
export const SprintRecapInline = ({ recap }) => {
  const [streak, setStreak] = useState(recap?.streak || null);
  useEffect(() => { setStreak(recap?.streak || null); }, [recap?.recap_key, recap?.streak]);
  if (!recap || !recap.items || recap.items.length === 0) return null;
  return (
    <div
      className="rounded-2xl border border-[#dadce0] bg-[#ffffff] p-6"
      data-testid="sprint-recap-inline"
    >
      <div className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <div>
          <p className="text-[10px] tracking-[0.2em] font-semibold text-app-action">
            SPRINT {recap.sprint_slot} · {recap.label.toUpperCase()} JUST WRAPPED
          </p>
          <h3
            className="text-xl font-semibold text-neutral-900 mt-1"
            style={{ fontFamily: "Roboto, sans-serif" }}
          >
            React to the work.
          </h3>
        </div>
        <div className="flex items-center gap-3">
          <StreakPill streak={streak} />
          <p className="text-xs text-neutral-500">{recap.minutes_since_end} min ago</p>
        </div>
      </div>
      <div className="space-y-2">
        {recap.items.map((item) => (
          <RecapItemRow key={item.id} item={item} onStreakUpdate={setStreak} />
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Modal (auto-shown once per recap)                                   */
/* ------------------------------------------------------------------ */
export const SprintRecapModal = ({ recap, isOpen, onClose }) => {
  const [streak, setStreak] = useState(recap?.streak || null);
  useEffect(() => { setStreak(recap?.streak || null); }, [recap?.recap_key, recap?.streak]);
  if (!isOpen || !recap || !recap.items || recap.items.length === 0) return null;
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="The work is done. Lift your team."
      description="React to the teammates who finished this Sprint."
      overlayClassName="fixed inset-0 z-[110] flex items-center justify-center bg-[#202124]/70 backdrop-blur-sm p-4"
      className="relative w-full max-w-xl rounded-2xl border border-[#dadce0] bg-white shadow-[0_8px_40px_-12px_rgba(60,64,67,0.35)] overflow-hidden"
      overlayTestId="sprint-recap-modal"
      dismissOnOutside={false}
    >
        <div className="px-6 pt-6 pb-4 border-b border-[#f8f9fa] bg-[#ffffff]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[10px] tracking-[0.2em] font-semibold text-app-action">
              SPRINT {recap.sprint_slot} · {recap.label.toUpperCase()} · WRAPPED {recap.minutes_since_end}M AGO
            </p>
            <StreakPill streak={streak} />
          </div>
          <h2
            className="text-2xl font-semibold text-neutral-900 mt-2"
            style={{ fontFamily: "Roboto, sans-serif" }}
          >
            The work is done. Lift your team.
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            One tap. They feel it.
          </p>
        </div>
        <div className="px-6 py-4 max-h-[55vh] overflow-y-auto space-y-2 bg-[#ffffff]">
          {recap.items.map((item) => (
            <RecapItemRow key={item.id} item={item} onStreakUpdate={setStreak} />
          ))}
        </div>
        <div className="px-6 py-3 border-t border-[#f8f9fa] bg-[#ffffff] flex items-center justify-between">
          <p className="text-xs italic text-neutral-500">Reactions are visible to your team only.</p>
          <button
            onClick={onClose}
            className="rounded-full px-4 py-1.5 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
            data-testid="recap-modal-close"
          >
            Done
          </button>
        </div>
    </AccessibleDialog>
  );
};

/* ------------------------------------------------------------------ */
/* Watcher, mount once on the authenticated shell                      */
/* ------------------------------------------------------------------ */
export const SprintRecapWatcher = () => {
  const [recap, setRecap] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  // One-screen Today: no recap pop-up at all. Teammate reactions show only
  // on Today's Sprint saved card.
  const { enabled: queued } = usePromptQueue();
  const slot = usePromptSlot('sprint-recap', modalOpen);

  // Poll once on mount + every 5 minutes. Defer initial fetch by 4s so the
  // critical post-login dashboard fetches (profile, commitments, circles)
  // get the network ahead of this best-effort poll.
  useEffect(() => {
    if (queued) return undefined;
    let cancelled = false;
    const fetchOverview = async () => {
      const t = localStorage.getItem("ultradia-token");
      if (!t) return;
      try {
        const r = await fetch(`${API_URL}/api/coworking/overview`, {
          headers: authHeader(),
        });
        if (!r.ok) return;
        const j = await r.json();
        if (cancelled) return;
        const lr = j.last_recap;
        if (lr && lr.just_ended && (lr.items || []).length > 0 && !isDismissed(lr.recap_key)) {
          setRecap(lr);
          setModalOpen(true);
        }
      } catch (e) {
        // Silent, recap is best-effort. Don't let a failed poll spam the user.
      }
    };
    const initialDelay = setTimeout(fetchOverview, 4000);
    const id = setInterval(fetchOverview, 5 * 60 * 1000);
    return () => { cancelled = true; clearTimeout(initialDelay); clearInterval(id); };
  }, [queued]);

  const handleClose = () => {
    if (recap?.recap_key) markDismissed(recap.recap_key);
    slot.dismiss();
    setModalOpen(false);
  };

  if (queued) return null;
  return <SprintRecapModal recap={recap} isOpen={slot.active} onClose={handleClose} />;
};

export default SprintRecapModal;
