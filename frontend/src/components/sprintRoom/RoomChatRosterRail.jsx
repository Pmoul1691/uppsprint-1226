import React, { useEffect, useRef } from "react";
import { ClipboardList, X, MessageSquare, Users } from "lucide-react";
import { RoomChatPanel } from "./RoomChatPanel";
import { ParticipantRosterPanel } from "./ParticipantRosterPanel";
import { useRoomRealtime } from "./RoomRealtimeProvider";

/* Single responsive side panel hosting the Chat + People tabs. ONE <aside>
 * instance serves both layouts: on mobile it's a fixed right-hand drawer with a
 * backdrop; from lg up it becomes `lg:static` and drops into the grid's 3rd
 * column (RoomChrome widens the grid template when open). Rendering one instance
 * (vs a desktop + mobile copy) avoids duplicate data-testids and double-mounted
 * chat panels. */
export const RoomChatRosterRail = ({
  open, tab, setTab, onClose, meetLayout = false,
  showWorkTab = false, workLabel = "Working on", workContent = null,
}) => {
  const rt = useRoomRealtime();
  const activeTabRef = useRef(null);
  const unread = rt ? rt.unread : 0;
  useEffect(() => {
    if (meetLayout && open) activeTabRef.current?.focus();
  }, [meetLayout, open, tab]);
  if (!open && !meetLayout) return null;

  const tabBtn = (key, label, Icon, badge) => (
    <button
      type="button"
      ref={tab === key ? activeTabRef : null}
      onClick={() => setTab(key)}
      data-testid={`sprint-room-rail-tab-${key}`}
      aria-selected={meetLayout ? tab === key : undefined}
      role={meetLayout ? "tab" : undefined}
      className={`relative flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 font-sans text-xs font-semibold tracking-wide border-b-2 transition-colors ${meetLayout ? "meet-room-rail-tab" : ""} ${
        tab === key ? "border-[var(--app-action)] text-[var(--ink)]" : "border-transparent text-[var(--ink-3)] hover:text-[var(--ink)]"
      }`}
    >
      <Icon size={14} />
      {label}
      {badge > 0 && tab !== key && (
        <span className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[var(--error)] text-[var(--app-on-action)] text-[10px] font-bold">
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </button>
  );

  return (
    <>
      {!meetLayout && <div className="lg:hidden fixed inset-0 z-[114] bg-black/50" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 right-0 z-[115] w-[88%] max-w-sm lg:static lg:z-auto lg:w-auto lg:max-w-none flex flex-col min-h-0 bg-[var(--canvas)] text-[var(--ink)] border-l border-[var(--line)] shadow-2xl lg:shadow-none ${meetLayout ? "meet-room-sidepanel" : ""}`}
        style={meetLayout && !open ? { display: "none" } : undefined}
        data-testid="sprint-room-rail"
        aria-label={meetLayout ? "Room panel" : "Chat and participants"}
        aria-hidden={meetLayout && !open ? "true" : undefined}
        role="complementary"
      >
        <div className="shrink-0 flex items-center border-b border-[var(--line)]" role={meetLayout ? "tablist" : undefined} aria-label={meetLayout ? "Room panel" : undefined}>
          {tabBtn("chat", "Chat", MessageSquare, unread)}
          {tabBtn("people", "People", Users, 0)}
          {showWorkTab && tabBtn("work", workLabel, ClipboardList, 0)}
          <button
            type="button"
            onClick={onClose}
            data-testid="sprint-room-rail-close"
            aria-label="Close room panel"
            className={`shrink-0 px-3 self-stretch text-[var(--ink-3)] hover:text-[var(--ink)] ${meetLayout ? "meet-room-rail-close" : ""}`}
            title="Close panel"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 min-h-0">
          {meetLayout ? (
            <>
              {open && tab === "chat" && <RoomChatPanel />}
              {open && tab === "people" && <ParticipantRosterPanel />}
              <div
                className="meet-work-panel"
                style={{ display: open && tab === "work" ? "block" : "none" }}
                aria-hidden={!open || tab !== "work"}
              >
                {workContent}
              </div>
            </>
          ) : tab === "chat" ? <RoomChatPanel /> : <ParticipantRosterPanel />}
        </div>
      </aside>
    </>
  );
};

export default RoomChatRosterRail;
