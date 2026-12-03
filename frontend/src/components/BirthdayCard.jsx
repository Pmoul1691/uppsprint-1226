import React, { useEffect, useState } from "react";

/**
 * BirthdayCard, pinned card at top of Relationships tab.
 * Fetches upcoming birthdays from Google Contacts (if connected) and
 * surfaces contacts whose birthday is within the next 14 days.
 *
 * Silent-fail: if Google Contacts isn't connected (404/401 on status),
 * the card renders nothing.
 */
const BirthdayCard = ({ isDarkMode, windowDays = 14 }) => {
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const [birthdays, setBirthdays] = useState(null);
  const [show, setShow] = useState(true);

  const authHeaders = () => {
    const t = localStorage.getItem("ultradia-token");
    return t ? { Authorization: `Bearer ${t}` } : {};
  };
  const fetchOpts = () => ({
    credentials: "include",
    headers: authHeaders(),
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await fetch(`${API_URL}/api/integrations/google-contacts/status`, fetchOpts());
        if (!s.ok) return;
        const sd = await s.json();
        if (!sd.connected) return;
        const r = await fetch(`${API_URL}/api/integrations/google-contacts/birthdays?days=${windowDays}`, fetchOpts());
        if (!r.ok) return;
        const d = await r.json();
        if (!cancelled) setBirthdays(d?.birthdays || []);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [windowDays]);

  if (!birthdays || birthdays.length === 0 || !show) return null;

  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const innerBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-400" : "text-[var(--text-light)]";
  const accent = "text-app-action";
  const accentBg = "bg-gradient-to-br from-app-action to-app-action-hover";

  const visible = birthdays.slice(0, 5);
  const extra = birthdays.length - visible.length;

  return (
    <div className={`mb-6 rounded-2xl border p-5 ${cardBg}`} data-testid="rm-birthday-card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg ${accentBg} text-[var(--app-on-action)] flex items-center justify-center shrink-0 text-sm font-bold`}>
            <span aria-label="birthday" role="img">🎂</span>
          </div>
          <div>
            <div className={`text-sm font-semibold ${text}`} data-testid="rm-birthday-title">
              {birthdays.length} upcoming {birthdays.length === 1 ? "birthday" : "birthdays"} · next {windowDays} days
            </div>
            <div className={`text-xs ${subtext}`}>
              From Google Contacts, a 60-second handwritten note is the highest-ROI touch.
            </div>
          </div>
        </div>
        <button
          onClick={() => setShow(false)}
          className={`text-xs ${subtext} hover:text-app-action underline`}
          data-testid="rm-birthday-dismiss"
        >
          Dismiss
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {visible.map((b) => (
          <BirthdayItem key={b.google_resource_name} b={b} innerBg={innerBg} text={text} subtext={subtext} accent={accent} />
        ))}
      </div>
      {extra > 0 && (
        <div className={`mt-3 text-xs ${subtext}`}>+ {extra} more this window</div>
      )}
    </div>
  );
};

const BirthdayItem = ({ b, innerBg, text, subtext, accent }) => {
  const label = b.days_away === 0 ? "today" : b.days_away === 1 ? "tomorrow" : `in ${b.days_away} days`;
  const first = b.given_name || (b.name || "").split(" ")[0] || "";
  const initials = (first[0] || "?").toUpperCase() + ((b.name || "").split(" ")[1]?.[0] || "").toUpperCase();
  return (
    <div className={`p-3 rounded-xl border flex items-center gap-3 ${innerBg}`} data-testid={`rm-birthday-item-${b.google_resource_name?.replace(/[^a-z0-9]/gi, "")}`}>
      {b.photo_url ? (
        <img src={b.photo_url} alt={b.name || "contact"} className="w-10 h-10 rounded-full object-cover shrink-0" referrerPolicy="no-referrer" />
      ) : (
        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-app-action to-app-action-hover text-[var(--app-on-action)] flex items-center justify-center text-sm font-bold shrink-0">
          {initials}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className={`text-sm font-semibold truncate ${text}`}>{b.name || "Unnamed"}</div>
        <div className={`text-xs ${subtext}`}>
          {formatMD(b.month, b.day)} · <span className={accent}>{label}</span>
          {b.turning_age ? ` · turns ${b.turning_age}` : ""}
        </div>
      </div>
    </div>
  );
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formatMD = (m, d) => `${MONTHS[(m || 1) - 1]} ${d}`;

export default BirthdayCard;
