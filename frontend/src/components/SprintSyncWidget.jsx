import React, { useEffect, useRef, useState } from "react";
import PopupCloseButton from './PopupCloseButton';
import { motion, AnimatePresence } from "framer-motion";
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { toast } from '@/lib/toast';

/**
 * SprintSyncWidget, shows on the Focus page above the Day-Rhythm bar.
 * Two things in one surface:
 *   (1) A "Propose a sprint" button that opens the create modal.
 *   (2) A live list of today's active syncs (yours + ones you've been
 *       invited to) with quick "I'm in" / "Not this one" buttons.
 *
 * Backend contract is in /app/backend/routes/sprint_syncs.py.
 */

const SPRINT_LABELS = {
  1: "Morning Focus",
  2: "Afternoon Push",
  3: "Evening Wrap",
};
const SPRINT_TIMES = {
  1: "08:00 to 09:30",
  2: "13:00 to 14:30",
  3: "16:00 to 17:30",
};

const SprintSyncWidget = ({ isDarkMode }) => {
  const [syncs, setSyncs] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [canPropose, setCanPropose] = useState(true);
  const pollRef = useRef(null);
  const gatedRef = useRef(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const load = async () => {
    if (!token || gatedRef.current) return;
    try {
      const r = await fetch(`${API_URL}/api/sprint-syncs/today`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (r.status === 403) {
        // Team-gated; a 403 will not change within a session, stop polling and
        // ignore later focus-triggered loads for the lifetime of this mount.
        setCanPropose(false);
        gatedRef.current = true;
        stopPolling();
        return;
      }
      if (!r.ok) return;
      const j = await r.json();
      setSyncs(j.syncs || []);
    } catch {
      // silent, passive widget
    }
  };

  useEffect(() => {
    load();
    pollRef.current = setInterval(load, 60_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { stopPolling(); window.removeEventListener("focus", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, API_URL]);

  // Non-team users see nothing.
  if (!canPropose && syncs.length === 0) return null;

  const respond = async (syncId, status) => {
    try {
      const r = await fetch(`${API_URL}/api/sprint-syncs/${syncId}/respond`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        toast.error(j.detail || "Could not respond.");
        return;
      }
      toast.success(status === "in" ? "You are in. Pete added it to your day." : "Got it. Not this one.");
      load();
    } catch {
      toast.error("Network error.");
    }
  };

  const close = async (syncId) => {
    try {
      await fetch(`${API_URL}/api/sprint-syncs/${syncId}/close`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      load();
    } catch { /* ignore */ }
  };

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const cardBg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";
  const border = isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]";

  return (
    <div className="mb-6" data-testid="sprint-sync-widget">
      <div className="flex items-center justify-between mb-3 px-1">
        <p className={`text-[10px] tracking-[0.2em] font-semibold text-app-action`}>
          SPRINT SYNC
        </p>
        {canPropose && (
          <button
            onClick={() => setShowCreate(true)}
            className="text-xs font-semibold text-app-action hover:text-app-action-hover transition-colors"
            data-testid="sprint-sync-propose-btn"
          >
            + Propose a sprint
          </button>
        )}
      </div>

      {syncs.length === 0 && canPropose && (
        <div className={`rounded-xl border border-dashed ${border} ${cardBg} px-5 py-4 text-center`}>
          <p className={`text-sm ${textSecondary}`}>
            No one on your team has proposed a sprint today. Be the one.
          </p>
        </div>
      )}

      <div className="space-y-2">
        <AnimatePresence>
          {syncs.map((s) => (
            <motion.div
              key={s.sync_id}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className={`rounded-xl border ${border} ${cardBg} px-5 py-4`}
              data-testid={`sprint-sync-card-${s.sync_id}`}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-semibold ${textPrimary}`}>
                    {s.is_proposer ? "You" : s.proposer_name}{" "}
                    <span className={textSecondary}>
                      {s.mode === "broadcast" ? "broadcasted" : "invited the team to"} Sprint {s.sprint_slot}
                    </span>
                  </p>
                  <p className={`text-xs ${textSecondary}`}>
                    {SPRINT_LABELS[s.sprint_slot]} · {SPRINT_TIMES[s.sprint_slot]}
                  </p>
                  {s.message && (
                    <p className={`text-sm italic mt-2 ${textSecondary}`}>&ldquo;{s.message}&rdquo;</p>
                  )}
                  <p className={`text-xs mt-2 ${textSecondary}`}>
                    {s.in_count} in
                    {s.out_count > 0 ? ` · ${s.out_count} out` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {s.is_proposer ? (
                    <button
                      onClick={() => close(s.sync_id)}
                      className={`text-xs ${textSecondary} hover:underline`}
                      data-testid={`sprint-sync-close-${s.sync_id}`}
                    >
                      Close
                    </button>
                  ) : s.my_response === "in" ? (
                    <span className="rounded-full px-3 py-1 text-xs font-semibold bg-app-action/20 text-app-action">You are in</span>
                  ) : s.my_response === "out" ? (
                    <span className={`text-xs ${textSecondary}`}>Skipped</span>
                  ) : (
                    <>
                      <button
                        onClick={() => respond(s.sync_id, "out")}
                        className={`text-xs ${textSecondary} hover:underline`}
                        data-testid={`sprint-sync-decline-${s.sync_id}`}
                      >
                        Not this one
                      </button>
                      <button
                        onClick={() => respond(s.sync_id, "in")}
                        className="rounded-full px-3 py-1.5 text-xs font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                        data-testid={`sprint-sync-accept-${s.sync_id}`}
                      >
                        I am in
                      </button>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <CreateSyncModal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => { setShowCreate(false); load(); }}
        isDarkMode={isDarkMode}
      />
    </div>
  );
};

/* ----------------------- Create modal ----------------------- */
const CreateSyncModal = ({ isOpen, onClose, onCreated, isDarkMode }) => {
  const [mode, setMode] = useState("broadcast");
  const [sprintSlot, setSprintSlot] = useState(2);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  useEffect(() => {
    if (isOpen) {
      setMode("broadcast");
      setSprintSlot(2);
      setMessage("");
      setSubmitting(false);
    }
  }, [isOpen]);

  const submit = async () => {
    setSubmitting(true);
    try {
      const r = await fetch(`${API_URL}/api/sprint-syncs`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ mode, sprint_slot: sprintSlot, message: message.trim() || null }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        toast.error(j.detail || "Could not send.");
        setSubmitting(false);
        return;
      }
      const j = await r.json();
      const n = j.emailed_count || 0;
      toast.success(n > 0 ? `Sent to ${n} teammate${n === 1 ? "" : "s"}.` : "Sent.");
      onCreated();
    } catch {
      toast.error("Network error.");
      setSubmitting(false);
    }
  };

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const inputBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Propose a Sprint"
      description="Send a sprint invitation to teammates."
      overlayClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      className={`relative w-full max-w-lg rounded-2xl border ${isDarkMode ? "border-neutral-800 bg-[#202124]" : "border-[var(--border-light)] bg-[var(--surface)]"} p-8 shadow-2xl`}
      overlayTestId="sprint-sync-create-modal"
      dismissOnOutside={false}
    >
        <PopupCloseButton onClose={onClose} label="Close Sprint invitation" />
        <p className="pr-12 text-[10px] tracking-[0.2em] font-semibold text-app-action mb-2">PROPOSE A SPRINT</p>
        <h2 className={`text-2xl font-semibold ${textPrimary} mb-2`}>Pull your team in.</h2>
        <p className={`${textSecondary} mb-6 text-sm`}>Pete will broadcast this to your team in-app and email. Anyone who accepts gets it added to their day.</p>

        <p className={`text-xs font-semibold ${textPrimary} mb-2`}>Mode</p>
        <div className="grid grid-cols-2 gap-2 mb-5">
          <button
            onClick={() => setMode("broadcast")}
            className={`text-left rounded-xl border-2 p-4 transition-colors ${mode === "broadcast" ? "border-app-action bg-app-action/10" : `${isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]"} hover:border-app-action/60`}`}
            data-testid="sprint-sync-mode-broadcast"
          >
            <p className={`text-sm font-semibold ${textPrimary}`}>Broadcast</p>
            <p className={`text-xs mt-1 ${textSecondary}`}>Loose intent. No RSVP needed.</p>
          </button>
          <button
            onClick={() => setMode("invite")}
            className={`text-left rounded-xl border-2 p-4 transition-colors ${mode === "invite" ? "border-app-action bg-app-action/10" : `${isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]"} hover:border-app-action/60`}`}
            data-testid="sprint-sync-mode-invite"
          >
            <p className={`text-sm font-semibold ${textPrimary}`}>Invite</p>
            <p className={`text-xs mt-1 ${textSecondary}`}>RSVP. Accepting blocks the sprint on their day.</p>
          </button>
        </div>

        <p className={`text-xs font-semibold ${textPrimary} mb-2`}>Sprint</p>
        <div className="grid grid-cols-3 gap-2 mb-5">
          {[1, 2, 3].map((slot) => (
            <button
              key={slot}
              onClick={() => setSprintSlot(slot)}
              className={`rounded-xl border-2 p-3 text-left transition-colors ${sprintSlot === slot ? "border-app-action bg-app-action/10" : `${isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]"} hover:border-app-action/60`}`}
              data-testid={`sprint-sync-slot-${slot}`}
            >
              <p className={`text-xs font-semibold ${textPrimary}`}>Sprint {slot}</p>
              <p className={`text-xs ${textSecondary}`}>{SPRINT_TIMES[slot]}</p>
            </button>
          ))}
        </div>

        <p className={`text-xs font-semibold ${textPrimary} mb-2`}>Message (optional)</p>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value.slice(0, 200))}
          rows={2}
          placeholder="What are you working on? Keep it tight."
          className={`w-full rounded-xl border ${inputBg} ${textPrimary} px-4 py-3 text-sm mb-6 resize-none focus:outline-none focus:border-app-action`}
          data-testid="sprint-sync-message-input"
        />

        <div className="flex items-center justify-between gap-3">
          <button onClick={onClose} className={`text-sm ${textSecondary} hover:underline`} data-testid="sprint-sync-cancel-btn">
            Not now
          </button>
          <button
            onClick={submit}
            disabled={submitting}
            className="rounded-full px-6 py-3 text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors disabled:opacity-50"
            data-testid="sprint-sync-submit-btn"
          >
            {submitting ? "Sending..." : (mode === "broadcast" ? "Broadcast it" : "Send invite")}
          </button>
        </div>
    </AccessibleDialog>
  );
};

export default SprintSyncWidget;
