import React, { useEffect, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { SPRINT_SCHEDULE } from "../../utils/constants";
import { parseMeta } from "./roomShared";

/* Pulls the user's commitments tagged to the current sprint_slot and renders
 * them in a "DO" group (the work items) plus a "RULES" group (environment
 * discipline). When nothing is tagged we tell the truth, the user didn't name
 * this sprint, and offer to adopt the Ultradian Method's suggested objectives.
 * Theme-aware styling matched to the room interior. */
export const ObjectivesSidebar = ({ sprintSlot }) => {
  const [objectives, setObjectives] = useState([]);
  const [loading, setLoading] = useState(true);
  // Locally-adopted suggested objectives (when the user has no commitments and
  // taps "Use these"). Adoption is best-effort POST + local; see adoptSuggested.
  const [adopted, setAdopted] = useState(null);
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
  const { localParticipant } = useLocalParticipant();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!token || !sprintSlot) { setLoading(false); return; }
      try {
        const r = await fetch(`${API_URL}/api/commitments`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!r.ok) return;
        const data = await r.json();
        // Accept either {commitments:[...]} or [...] response shape
        const items = Array.isArray(data) ? data : (data.commitments || []);
        const filtered = items
          .filter((c) => !c.completed)
          .filter((c) => (c.sprintSlot || c.sprint_slot) === sprintSlot)
          .slice(0, 3);
        if (!cancelled) setObjectives(filtered);
      } catch { /* fail silent */ }
      finally { if (!cancelled) setLoading(false); }
    };
    load();
    return () => { cancelled = true; };
  }, [API_URL, token, sprintSlot]);

  // In-room "What's next" action, mark the current objective complete without
  // leaving the room, then advance to the next. Optimistic remove.
  const markDone = async (c) => {
    if (!c?.id) return;
    const text = (c.title || c.task || "").trim();
    setObjectives((prev) => prev.filter((o) => o.id !== c.id));
    // Broadcast the completion to the room: flag this commitment as done in our
    // own LiveKit metadata so every other member's tile + roster shows a live
    // checkmark next to it (no rejoin needed, metadata changes propagate).
    if (localParticipant && text) {
      try {
        const meta = parseMeta(localParticipant.metadata) || {};
        const done = Array.isArray(meta.completed) ? meta.completed : [];
        if (!done.includes(text)) {
          await localParticipant.setMetadata(JSON.stringify({ ...meta, completed: [...done, text] }));
        }
      } catch { /* permission/transport, non-fatal, backend still records it */ }
    }
    try {
      await fetch(`${API_URL}/api/commitments/${c.id}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ completed: true, completed_at: new Date().toISOString() }),
      });
    } catch { /* fail silent, list already advanced */ }
  };

  const guide = SPRINT_SCHEDULE.find((s) => s.id === sprintSlot);

  // Adopt the suggested objectives into the DO list. Best-effort: try the same
  // POST /api/commitments path the app uses elsewhere; whether it succeeds or
  // not we adopt them locally so the room reflects the choice immediately.
  const adoptSuggested = async () => {
    const tasks = guide?.tasks || [];
    // Local adoption, synthesize commitment-shaped objects the DO list renders.
    const local = tasks.map((t, i) => ({ id: `adopted-${i}`, title: t, _local: true }));
    setAdopted(local);
    setObjectives(local);
    // Also mirror the choice into our LiveKit metadata so the room roster/tiles
    // reflect it live, matching the mid-room commitments editor's behavior.
    if (localParticipant) {
      try {
        const meta = parseMeta(localParticipant.metadata) || {};
        await localParticipant.setMetadata(JSON.stringify({ ...meta, commitments: tasks.slice(0, 3) }));
      } catch { /* non-fatal */ }
    }
    // Best-effort backend persistence, create commitments tagged to this slot.
    if (token) {
      tasks.forEach((t) => {
        fetch(`${API_URL}/api/commitments`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ title: t, task: t, sprint_slot: sprintSlot }),
        }).catch(() => { /* local-only fallback is fine */ });
      });
    }
  };

  // Convert the current slot's start time (e.g. "07:30") into a friendly clock.
  const slotStartLabel = (() => {
    if (!guide?.start) return "this";
    const [h, m] = guide.start.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  })();

  const hasWork = objectives.length > 0 || (adopted && adopted.length > 0);

  // Environment discipline items, the RULES group. Static, brand-plain tone.
  const rules = [
    "Phone in the drawer. No input during recovery.",
    "Mics muted during focus. Recap recordings are announced.",
  ];

  return (
    <aside
      className="hidden lg:flex flex-col border-r border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] p-8 overflow-auto"
      data-testid="sprint-room-objectives"
      aria-label="Your Commitments for this Sprint"
    >
      {/* ---------------------------- DO group ---------------------------- */}
      <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-5">
        Do
      </p>

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)]" />
          ))}
        </div>
      ) : !hasWork ? (
        <div data-testid="sprint-room-suggested-tasks">
          <p className="font-sans text-sm text-[var(--ink-2)] leading-relaxed mb-4">
            You didn&rsquo;t name this Sprint. The{" "}
            <span className="font-semibold text-[var(--ink)]">{slotStartLabel}</span> slot is usually{" "}
            <span className="font-semibold text-[var(--ink)]">{guide?.name || `Sprint ${sprintSlot}`}</span>{" "}
            in the Ultradian Method©. Use these Commitments?
          </p>
          <ol className="space-y-0 mb-5">
            {(guide?.tasks || []).map((t, idx) => (
              <li
                key={idx}
                className="flex items-start gap-4 py-3 border-b border-[var(--line)] last:border-b-0"
                data-testid={`sprint-room-suggested-${idx + 1}`}
              >
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-wash)] text-[var(--app-action)] text-[10px] font-bold tabular-nums">
                  {idx + 1}
                </span>
                <p className="font-sans text-sm text-[var(--ink)] leading-snug">{t}</p>
              </li>
            ))}
          </ol>
          <button
            onClick={adoptSuggested}
            data-testid="sprint-room-use-suggested-btn"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] px-5 font-sans text-base font-semibold tracking-wide hover:bg-[var(--app-action-hover)] transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            Use these
          </button>
        </div>
      ) : (
        <ol className="space-y-0" data-testid="sprint-room-objectives-list">
          {objectives.map((c, idx) => (
            <li
              key={c.id || idx}
              className={`flex items-start gap-3 py-3 border-b border-[var(--line)] last:border-b-0 ${idx === 0 ? "rounded-lg -mx-2 px-2 bg-[var(--paper)]" : ""}`}
              data-testid={`sprint-room-objective-${idx + 1}`}
            >
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] text-[10px] font-bold tabular-nums">
                {idx + 1}
              </span>
              <div className="flex-1 min-w-0">
                {idx === 0 && (
                  <p className="font-sans text-[9px] font-bold tracking-[0.18em] uppercase text-[var(--error)] mb-1">
                    What&rsquo;s next
                  </p>
                )}
                {(c.title || c.task) ? (
                  <p className="font-sans text-sm text-[var(--ink)] leading-snug">
                    {c.title || c.task}
                  </p>
                ) : (
                  <p className="font-sans text-sm italic text-[var(--app-action)] leading-snug">
                    Name this Commitment &rarr;
                  </p>
                )}
              </div>
              <button
                onClick={() => markDone(c)}
                title="Mark done"
                data-testid={`sprint-room-objective-done-${idx + 1}`}
                className="mt-0.5 shrink-0 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--app-action)] text-[var(--app-action)] hover:bg-[var(--app-action)] hover:text-[var(--app-on-action)] transition-colors"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </button>
            </li>
          ))}
        </ol>
      )}

      {/* ---------------------------- RULES group ---------------------------- */}
      <p className="mt-10 font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-4">
        Rules
      </p>
      <ul className="space-y-3" data-testid="sprint-room-rules-list">
        {rules.map((r, idx) => (
          <li key={idx} className="flex items-start gap-3">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ink-3)]" />
            <p className="font-sans text-sm text-[var(--ink-2)] leading-snug">{r}</p>
          </li>
        ))}
      </ul>

      <p className="mt-auto pt-12 font-sans text-[11px] italic text-[var(--ink-3)] leading-snug">
        Any recap recording is announced. Muted by default. Unmute yourself any time.
      </p>
    </aside>
  );
};

export default ObjectivesSidebar;
