import React, { useState, useEffect, useRef, useMemo } from 'react';
import { TierBadge, TouchProgressDots } from './cards';
import { TOUCH_ORDER, TOUCH_LABEL, TOUCH_LONG } from './constants';
import { BrandText } from '../Logo';

/* Contact rows + conversation panel, extracted from RelationshipManagementPage (Phase 3). */
export const SimpleContactRow = ({ contact, busyId, onAction, isDarkMode }) => {
  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const initials = useMemo(() => {
    const parts = (contact.name || "").trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
  }, [contact.name]);
  const lastTouchStr = useMemo(() => {
    const lc = contact.last_communication;
    if (!lc?.date) return null;
    try {
      const d = new Date(lc.date);
      const days = Math.floor((Date.now() - d.getTime()) / 86400000);
      if (days <= 0) return "today";
      if (days === 1) return "yesterday";
      if (days < 30) return `${days}d ago`;
      const m = Math.floor(days / 30);
      return `${m}mo ago`;
    } catch { return null; }
  }, [contact.last_communication]);
  const Action = ({ verb, label, color = "" }) => (
    <button
      onClick={() => onAction(contact.id, verb)}
      disabled={busyId === `${contact.id}-${verb}`}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${color || (isDarkMode ? "bg-neutral-800 hover:bg-neutral-700 text-white" : "bg-[var(--section-tint)] hover:bg-[var(--border-light)] text-[var(--ink)]")}`}
      data-testid={`rm-action-${verb}-${contact.id}`}
    >
      {busyId === `${contact.id}-${verb}` ? "…" : label}
    </button>
  );

  // Six-channel dropdown, shows all prescribed touches from the Six-Touch
  // method even in simple mode, so the user can log any kind of outreach
  // (text / FB DM / IG DM / LinkedIn / call / handwritten note) from the
  // same control. Clicking outside or selecting closes the menu.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const handleChannel = (verb) => {
    setMenuOpen(false);
    onAction(contact.id, verb);
  };
  const anyChannelBusy = TOUCH_ORDER.some((t) => busyId === `${contact.id}-${t}`);
  const menuBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const itemHover = isDarkMode ? "hover:bg-neutral-800" : "hover:bg-[var(--section-tint)]";
  return (
    <div className={`rounded-xl border p-4 transition ${cardBg} ${contact.touched_today ? "opacity-60" : ""}`} data-testid={`rm-contact-${contact.id}`}>
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)] flex items-center justify-center text-[var(--app-on-action)] font-bold shrink-0">{initials}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <h3 className={`font-semibold ${text}`}>{contact.name}</h3>
            {contact.stage && <span className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? "bg-neutral-800 text-neutral-300" : "bg-[var(--section-tint)] text-[var(--text-secondary)]"}`}>{contact.stage}</span>}
            {contact.birthday_label && (
              <span
                className="text-xs px-2 py-0.5 rounded-full font-semibold bg-gradient-to-r from-[var(--app-action)] to-[var(--app-action-hover)] text-[var(--app-on-action)]"
                title={contact.birthday_turning_age ? `Turns ${contact.birthday_turning_age}` : ""}
                data-testid={`rm-birthday-${contact.id}`}
              >
                🎂 {contact.birthday_label}
              </span>
            )}
            {contact.touched_today && (
              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                contact.touch_source === "skipped"
                  ? (isDarkMode ? "bg-neutral-700/40 text-neutral-300" : "bg-[var(--section-tint)] text-[var(--text-secondary)]")
                  : contact.touch_source === "fub" ? "bg-[var(--app-action-dim)] text-[var(--app-action-hover)]" : "bg-emerald-500/20 text-emerald-600"
              }`} data-testid={`rm-source-${contact.id}`}>
                <BrandText>{contact.touch_source === "skipped"
                  ? "↷ Skipped today"
                  : contact.touch_source === "fub" ? "✓ Touched via FUB today"
                  : contact.touch_source === "both" ? "✓ Touched today (UpSprint.io + FUB)"
                  : "✓ Touched today"}</BrandText>
              </span>
            )}
          </div>
          <div className={`mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm ${subtext}`}>
            {contact.phone && <a href={`tel:${contact.phone}`} className={`hover:underline ${isDarkMode ? "text-neutral-300" : "text-[var(--ink)]"}`}>{contact.phone}</a>}
            {contact.email && <a href={`mailto:${contact.email}`} className={`hover:underline ${isDarkMode ? "text-neutral-300" : "text-[var(--ink)]"}`}>{contact.email}</a>}
            {lastTouchStr && <span>Last: {lastTouchStr}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0 items-center">
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              disabled={anyChannelBusy || contact.touched_today}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)]"
              data-testid={`rm-channel-menu-${contact.id}`}
            >
              {anyChannelBusy ? "…" : "Log touch ▾"}
            </button>
            {menuOpen && (
              <div
                className={`absolute right-0 mt-1 w-52 rounded-lg shadow-lg border z-20 ${menuBg}`}
                data-testid={`rm-channel-menu-list-${contact.id}`}
              >
                <ul className="py-1">
                  {TOUCH_ORDER.map((t, i) => (
                    <li key={t}>
                      <button
                        type="button"
                        onClick={() => handleChannel(t)}
                        className={`w-full text-left px-3 py-2 text-sm font-medium transition ${itemHover} ${text}`}
                        data-testid={`rm-channel-${t}-${contact.id}`}
                      >
                        <span className={`inline-block w-5 mr-2 text-xs ${subtext}`}>{i + 1}.</span>
                        {TOUCH_LONG[t]}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <Action verb="skipped" label="Skip" color={isDarkMode ? "text-neutral-500 hover:text-neutral-300" : "text-[var(--text-secondary)] hover:text-[var(--ink)]"} />
        </div>
      </div>
    </div>
  );
};

export const SixTouchContactRow = ({ contact, templates, busyId, onAction, loadConversation, isDarkMode }) => {
  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const innerBg = isDarkMode ? "bg-[#292a2d] border-neutral-800" : "bg-[var(--section-tint)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";

  const [scriptOpen, setScriptOpen] = useState(false);
  const [convoOpen, setConvoOpen] = useState(false);
  const [convo, setConvo] = useState(null); // { items, count, bodies_redacted_by_fub, ... }
  const [convoLoading, setConvoLoading] = useState(false);

  const initials = useMemo(() => {
    const parts = (contact.name || "").trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
  }, [contact.name]);

  const firstName = useMemo(
    () => (contact.name || "").trim().split(/\s+/)[0] || "",
    [contact.name]
  );

  const next = contact.next_touch_type;
  const tpl = useMemo(
    () => (templates || []).find((t) => t.type === next),
    [templates, next]
  );
  const tplPersonalized = useMemo(
    () => (tpl?.template || "").replaceAll("[Name]", firstName || "[Name]"),
    [tpl, firstName]
  );

  const overdueLabel = useMemo(() => {
    const o = contact.days_overdue;
    if (o == null) return null;
    if (o > 0) return `${o}d overdue`;
    if (o === 0) return "due today";
    return `due in ${-o}d`;
  }, [contact.days_overdue]);

  const handleConvoToggle = async () => {
    const next = !convoOpen;
    setConvoOpen(next);
    if (next && !convo && loadConversation) {
      setConvoLoading(true);
      try {
        const data = await loadConversation(contact.id);
        setConvo(data || { items: [], count: 0 });
      } finally {
        setConvoLoading(false);
      }
    }
  };

  const ChannelButton = ({ verb, label, primary }) => (
    <button
      onClick={() => onAction(contact.id, verb, verb)}
      disabled={busyId === `${contact.id}-${verb}`}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${
        primary
          ? "bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)] text-[var(--app-on-action)] shadow"
          : isDarkMode
          ? "bg-neutral-800 hover:bg-neutral-700 text-white"
          : "bg-[var(--section-tint)] hover:bg-[var(--border-light)] text-[var(--ink)]"
      }`}
      data-testid={`rm-action-${verb}-${contact.id}`}
    >
      {busyId === `${contact.id}-${verb}` ? "…" : label}
    </button>
  );

  return (
    <div
      className={`rounded-xl border p-4 transition ${cardBg} ${contact.touched_today ? "opacity-70" : ""}`}
      data-testid={`rm-contact-${contact.id}`}
    >
      <div className="flex items-start gap-4">
        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)] flex items-center justify-center text-[var(--app-on-action)] font-bold shrink-0">
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <h3 className={`font-semibold ${text}`}>{contact.name}</h3>
            {contact.tier && <TierBadge tier={contact.tier} isDarkMode={isDarkMode} />}
            {contact.stage && (
              <span className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? "bg-neutral-800 text-neutral-300" : "bg-[var(--section-tint)] text-[var(--text-secondary)]"}`}>
                {contact.stage}
              </span>
            )}
            {contact.birthday_label && (
              <span
                className="text-xs px-2 py-0.5 rounded-full font-semibold bg-gradient-to-r from-[var(--app-action)] to-[var(--app-action-hover)] text-[var(--app-on-action)]"
                title={contact.birthday_turning_age ? `Turns ${contact.birthday_turning_age}` : ""}
                data-testid={`rm-birthday-${contact.id}`}
              >
                🎂 {contact.birthday_label}
              </span>
            )}
            {next && !contact.touched_today && (
              <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-[var(--app-action-dim)] text-[var(--app-action)]">
                Next: {TOUCH_LONG[next]}
              </span>
            )}
            {contact.touched_today && (
              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                contact.skipped_today
                  ? (isDarkMode ? "bg-neutral-700/40 text-neutral-300" : "bg-[var(--section-tint)] text-[var(--text-secondary)]")
                  : "bg-emerald-500/20 text-emerald-600"
              }`} data-testid={`rm-source-${contact.id}`}>
                {contact.skipped_today ? "↷ Skipped today" : "✓ Touched today"}
              </span>
            )}
            {overdueLabel && !contact.touched_today && (
              <span className={`text-xs ${subtext}`}>{overdueLabel}</span>
            )}
          </div>
          <div className={`mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm ${subtext}`}>
            {contact.phone && <a href={`tel:${contact.phone}`} className={`hover:underline ${isDarkMode ? "text-neutral-300" : "text-[var(--ink)]"}`}>{contact.phone}</a>}
            {contact.email && <a href={`mailto:${contact.email}`} className={`hover:underline ${isDarkMode ? "text-neutral-300" : "text-[var(--ink)]"}`}>{contact.email}</a>}
          </div>
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            <TouchProgressDots completed={contact.completed_touches} next={next} isDarkMode={isDarkMode} />
            <span className={`text-xs ${subtext}`}>{contact.completed_count}/6 touches this cycle</span>
            {tpl && (
              <button
                onClick={() => setScriptOpen((v) => !v)}
                className={`text-xs underline ${action}`}
                data-testid={`rm-script-toggle-${contact.id}`}
              >
                {scriptOpen ? "Hide script" : "View script"}
              </button>
            )}
            <button
              onClick={handleConvoToggle}
              className={`text-xs underline ${action}`}
              data-testid={`rm-convo-toggle-${contact.id}`}
            >
              {convoOpen ? "Hide history" : "View history"}
            </button>
          </div>
        </div>
      </div>

      {/* Script panel */}
      {scriptOpen && tpl && (
        <div className={`mt-4 p-4 rounded-xl border ${innerBg}`} data-testid={`rm-script-panel-${contact.id}`}>
          <div className="flex items-center justify-between mb-2">
            <div className={`text-sm font-semibold ${text}`}>
              Touch {tpl.order} of 6 · {tpl.label}
            </div>
            <button
              onClick={() => navigator.clipboard?.writeText(tplPersonalized)}
              className={`text-xs underline ${action}`}
              data-testid={`rm-script-copy-${contact.id}`}
            >
              Copy template
            </button>
          </div>
          <div className={`text-sm ${text} whitespace-pre-wrap leading-relaxed p-3 rounded-lg border ${isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]"}`}>
            {tplPersonalized}
          </div>
          {tpl.principles?.length > 0 && (
            <div className="mt-3">
              <div className={`text-xs uppercase font-semibold ${action}`}>Key elements</div>
              <ul className={`mt-1 text-xs space-y-0.5 ${subtext}`}>
                {tpl.principles.map((p, i) => <li key={i}>· {p}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Conversation panel */}
      {convoOpen && (
        <ConversationPanel
          loading={convoLoading}
          convo={convo}
          contact={contact}
          isDarkMode={isDarkMode}
        />
      )}

      {/* Action buttons */}
      <div className="mt-3 flex flex-wrap gap-2">
        {next && (
          <ChannelButton verb={next} label={`Mark ${TOUCH_LONG[next]} ✓`} primary />
        )}
        {/* Allow logging any other channel out of rotation */}
        {TOUCH_ORDER.filter((t) => t !== next).map((t) => (
          <ChannelButton key={t} verb={t} label={TOUCH_LABEL[t]} />
        ))}
        <ChannelButton verb="skipped" label="Skip" />
      </div>
    </div>
  );
};

const ConversationPanel = ({ loading, convo, contact, isDarkMode }) => {
  const innerBg = isDarkMode ? "bg-[#292a2d] border-neutral-800" : "bg-[var(--section-tint)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";

  if (loading) {
    return (
      <div className={`mt-4 p-4 rounded-xl border ${innerBg}`} data-testid={`rm-convo-panel-${contact.id}`}>
        <div className={`text-sm ${subtext}`}>Loading conversation history…</div>
      </div>
    );
  }

  if (!convo || convo.count === 0) {
    return (
      <div className={`mt-4 p-4 rounded-xl border ${innerBg}`} data-testid={`rm-convo-panel-${contact.id}`}>
        <div className={`text-sm ${subtext}`}>
          No texts or calls recorded in Follow Up Boss for this contact.
        </div>
        <div className={`text-xs mt-2 ${subtext}`}>
          Tip: only conversations sent through FUB Number, FUB-connected Twilio, or logged manually appear here. Personal iMessage/SMS isn't synced to FUB.
        </div>
      </div>
    );
  }

  return (
    <div className={`mt-4 p-4 rounded-xl border ${innerBg}`} data-testid={`rm-convo-panel-${contact.id}`}>
      <div className="flex items-center justify-between mb-2">
        <div className={`text-sm font-semibold ${text}`}>
          Recent activity · {convo.text_count || 0} texts · {convo.call_count || 0} calls
        </div>
        <span className={`text-xs ${subtext}`}>showing last {Math.min(convo.items.length, 8)}</span>
      </div>

      {convo.bodies_redacted_by_fub && (
        <div className="mb-2 p-2 rounded-md text-xs bg-[var(--section-tint)] text-[var(--text-secondary)]" data-testid={`rm-convo-redacted-${contact.id}`}>
          FUB has redacted message bodies for privacy. To see content, enable "Show texts in API" inside Follow Up Boss → Admin → API.
        </div>
      )}

      <div className="space-y-2">
        {convo.items.slice(0, 8).map((it, i) => (
          <ConvoItem key={`${it.kind}-${it.id}-${i}`} item={it} isDarkMode={isDarkMode} />
        ))}
      </div>

      <div className="mt-3 flex justify-end">
        <a
          href={`https://app.followupboss.com/2/people/view/${contact.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`text-xs underline ${action}`}
          data-testid={`rm-convo-fub-link-${contact.id}`}
        >
          Open full thread in Follow Up Boss ↗
        </a>
      </div>
    </div>
  );
};

const ConvoItem = ({ item, isDarkMode }) => {
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-500" : "text-[var(--text-secondary)]";
  const isOut = item.direction === "out";
  const isCall = item.kind === "call";
  const dotCls = isCall
    ? "bg-purple-400"
    : isOut
    ? "bg-[var(--app-action)]"
    : "bg-[var(--status-warning)]";
  const date = item.created ? new Date(item.created) : null;
  const dateStr = date && !isNaN(date) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" }) : "";
  const body = item.body_redacted ? "(content hidden by FUB)" : (item.body || "");
  return (
    <div className="flex items-start gap-2">
      <div className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
      <div className="flex-1 min-w-0">
        <div className={`text-xs ${subtext}`}>
          <span className="font-semibold uppercase">{isCall ? "CALL" : "TEXT"}</span>
          <span> · {isOut ? "outgoing" : "incoming"}</span>
          {dateStr && <span> · {dateStr}</span>}
        </div>
        <div className={`text-sm ${text} ${item.body_redacted ? "italic opacity-70" : ""}`}>
          {body || (isCall ? "Call logged" : "")}
        </div>
      </div>
    </div>
  );
};

