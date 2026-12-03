import React, { useEffect, useRef, useState, useCallback } from "react";
import { toast } from '@/lib/toast';
import { Radio } from "lucide-react";
import CreateRoomNowButton from "../CreateRoomNowButton";

const API_URL = process.env.REACT_APP_BACKEND_URL;

/**
 * PresencePanel, the in-product replacement for the WhatsApp "who's available
 * to co-work right now?" group (focus-group feature #6).
 *
 * Shows who is online on Upsprint right now, lets the user broadcast a
 * "looking for a partner" status, and toasts when someone new starts looking.
 * Presence itself is kept fresh by the app-wide heartbeat in App.js.
 */
const PresencePanel = ({ isDarkMode }) => {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const prevLookers = useRef(new Set());
  const firstLoad = useRef(true);
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API_URL}/api/presence/available`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const j = await r.json();
      if (typeof j.me_looking !== 'boolean') return;
      // Notify when someone NEW starts looking (skip the first load so we don't
      // fire a burst of toasts for people who were already looking).
      const currentIds = new Set((j.lookers || []).map((l) => l.user_id));
      if (!firstLoad.current) {
        for (const l of j.lookers || []) {
          if (!prevLookers.current.has(l.user_id)) {
            toast(`${(l.name || "Someone").split(" ")[0]} is looking for a co-working partner`, { icon: "👋" });
          }
        }
      }
      prevLookers.current = currentIds;
      firstLoad.current = false;
      setData(j);
    } catch { /* silent */ }
  }, [token]);

  useEffect(() => {
    load();
    const id = setInterval(load, 25_000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [load]);

  const toggleLooking = async () => {
    if (busy || !token || !data) return;
    setBusy(true);
    const next = data.me_looking !== true;
    try {
      const r = await fetch(`${API_URL}/api/presence/looking`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ looking: next }),
      });
      if (r.ok) {
        setData((d) => ({ ...(d || {}), me_looking: next }));
        toast(next ? "You're broadcasting: looking for a partner" : "You're no longer looking for a partner");
        load();
      } else {
        toast.error("Could not update your status.");
      }
    } catch {
      toast.error("Could not update your status.");
    } finally {
      setBusy(false);
    }
  };

  const textPrimary = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const textSecondary = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const border = isDarkMode ? "border-neutral-800" : "border-[var(--border-light)]";
  const cardBg = isDarkMode ? "bg-[#202124]" : "bg-[var(--surface)]";

  const online = data?.online || [];
  const lookers = data?.lookers || [];
  const meLooking = !!data?.me_looking;

  return (
    <section data-testid="presence-panel">
      <div className="flex items-center gap-3 mb-4">
        <p className="text-xs tracking-[0.12em] uppercase font-semibold text-app-action">WHO'S AROUND</p>
        <div className={`h-px flex-1 ${isDarkMode ? "bg-neutral-800" : "bg-[#ECECF1]"}`} />
      </div>

      <div className={`rounded-3xl border ${border} ${cardBg} p-5 sm:p-6`}>
        {/* Online row + your broadcast toggle */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            {online.length > 0 ? (
              <div className="flex -space-x-2" data-testid="presence-online-stack">
                {online.slice(0, 6).map((p) => (
                  <PresenceAvatar key={p.user_id} name={p.name} picture={p.picture} size={30} ring />
                ))}
              </div>
            ) : (
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-app-action" />
            )}
            <p className={`text-sm ${textPrimary}`} data-testid="presence-online-count">
              {online.length > 0 ? (
                <><span className="font-semibold">{online.length}</span> {online.length === 1 ? "person" : "people"} online now</>
              ) : (
                <span className={textSecondary}>You're the first one here. Broadcast below and pull someone in.</span>
              )}
            </p>
          </div>

          <button
            onClick={toggleLooking}
            disabled={busy || !data}
            data-testid="presence-looking-toggle"
            aria-pressed={meLooking}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60 ${
              meLooking
                ? (isDarkMode ? "bg-[var(--status-error)] text-white hover:bg-[#C5221F]" : "border border-app-action bg-[var(--surface)] text-app-action hover:bg-[#FBF3F4]")
                : (isDarkMode ? "bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover" : "bg-[var(--ink)] text-white hover:bg-[#2A2A36]")
            }`}
          >
            <Radio aria-hidden="true" className={`h-4 w-4 ${meLooking ? "motion-safe:animate-pulse" : ""}`} />
            {meLooking ? "Looking for a partner · live" : "Looking for a partner"}
          </button>
        </div>

        {/* Lookers, the actual matchmaking signal */}
        {lookers.length > 0 && (
          <div className={`mt-5 pt-5 border-t ${isDarkMode ? "border-neutral-800" : "border-[#ECECF1]"}`} data-testid="presence-lookers">
            <p className="text-xs tracking-[0.12em] uppercase font-semibold text-app-action mb-3 flex items-center gap-2">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-app-action motion-safe:animate-pulse" />
              LOOKING FOR A PARTNER RIGHT NOW
            </p>
            <div className={isDarkMode ? "divide-y divide-neutral-800" : "divide-y divide-[#F2F2F6]"}>
              {lookers.map((p) => (
                <div
                  key={p.user_id}
                  className="flex items-center gap-3 py-3"
                  data-testid={`presence-looker-${p.user_id}`}
                >
                  <PresenceAvatar name={p.name} picture={p.picture} size={34} />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold ${textPrimary} truncate`}>{p.name || "Someone"}</p>
                    <p className={`text-xs ${textSecondary} truncate`}>
                      {p.occupation ? `${p.occupation} · ` : ""}looking {sinceLabel(p.looking_since)}
                    </p>
                  </div>
                  <CreateRoomNowButton variant="primary" className={isDarkMode ? "" : "!bg-[var(--ink)] !text-white hover:!bg-[#2A2A36] !shadow-none"} />
                </div>
              ))}
            </div>
            <p className={`text-xs ${textSecondary} mt-3`}>
              Spin up a room and the link is theirs to join. That's the whole handshake.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

const sinceLabel = (iso) => {
  if (!iso) return "now";
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h`;
};

const PresenceAvatar = ({ name, picture, size = 30, ring }) => {
  const initial = (name || "?").charAt(0).toUpperCase();
  const ringCls = ring ? "ring-2 ring-[#ffffff] dark:ring-[#202124]" : "";
  if (picture) {
    return (
      <img
        src={picture}
        alt={name || ""}
        style={{ width: size, height: size }}
        className={`rounded-full object-cover ${ringCls}`}
        onError={(e) => { e.currentTarget.style.display = "none"; }}
      />
    );
  }
  return (
    <div
      className={`rounded-full bg-app-action/20 text-app-action font-bold flex items-center justify-center shrink-0 ${ringCls}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {initial}
    </div>
  );
};

export default PresencePanel;
