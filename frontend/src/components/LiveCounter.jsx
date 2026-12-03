import React, { useEffect, useState } from 'react';
import { BrandText } from './Logo';

/* Live social-proof counter, public, unauthenticated. Hits the cached
 * /api/coworking/live-counter endpoint and renders the most relevant non-zero
 * metric. Renders NOTHING if everything is zero (never an embarrassing "0").
 *
 * Props:
 *   noun / nounPlural, subject word (default "member"/"members"; pass
 *                       "person"/"people" for the universal-coworking surfaces).
 *   className, extra classes on the pill (e.g. spacing).
 *   testid, data-testid override for stable selectors.
 *   showAvatars, when true and the active bucket has real faces, render
 *                       an overlapping avatar stack and a "Name + N others"
 *                       label for stronger cold-traffic conversion.
 */
const LiveCounter = ({ noun = 'member', nounPlural = 'members', className = '', testid = 'live-counter', showAvatars = false }) => {
  const [data, setData] = useState(null);
  const API_URL = process.env.REACT_APP_BACKEND_URL;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Right-sized polling: skip work while the tab is hidden.
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const r = await fetch(`${API_URL}/api/coworking/live-counter`);
        if (!r.ok) return;
        const j = await r.json();
        if (!cancelled) setData(j);
      } catch { /* fail silent, hero just won't show a counter */ }
    };
    load();
    const id = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [API_URL]);

  if (!data) return null;
  const liveNow = Number(data.live_now || 0);
  const today = Number(data.sprinted_today || 0);
  const done24h = Number(data.completed_24h || 0);
  const avatars = Array.isArray(data.avatars) ? data.avatars : [];

  let label = null;
  let dotClass = 'bg-[#ea4335]';
  let isLive = false;
  let count = 0;
  let verb = '';
  if (liveNow > 0) {
    count = liveNow;
    verb = 'sprinting right now';
    label = `${liveNow.toLocaleString()} ${liveNow === 1 ? noun : nounPlural} ${verb}`;
    isLive = true;
  } else if (today > 0) {
    count = today;
    verb = 'sprinted on UpSprint.io today';
    label = `${today.toLocaleString()} ${today === 1 ? noun : nounPlural} ${verb}`;
    dotClass = 'bg-[#C8862C]';
  } else if (done24h > 0) {
    label = `${done24h.toLocaleString()} commitments closed in the last 24 hours`;
    dotClass = 'bg-[#C8862C]';
  } else {
    return null;
  }

  // When avatars are available for the active bucket, prefer a face-pile +
  // "First + N others …" label (only on surfaces that opt in via showAvatars).
  const useFaces = showAvatars && count > 0 && avatars.length > 0;
  if (useFaces) {
    const firstName = (avatars[0].name || '').trim().split(' ')[0] || 'Someone';
    const others = count - 1;
    label = others > 0
      ? `${firstName} + ${others.toLocaleString()} ${others === 1 ? 'other' : 'others'} ${verb}`
      : `${firstName} is ${verb}`;
  }

  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-full bg-white/70 border border-[#dadce0] px-3 py-1.5 text-[12px] font-semibold text-[#202124] ${className}`}
      data-testid={testid}
      aria-live="polite"
    >
      {useFaces ? (
        <div className="flex -space-x-2" data-testid={`${testid}-avatars`}>
          {avatars.slice(0, 5).map((a, i) => (
            <img
              key={i}
              src={a.picture}
              alt={a.name || 'sprinter'}
              loading="lazy"
              className="h-6 w-6 rounded-full border-2 border-[#ffffff] object-cover bg-[#dadce0]"
            />
          ))}
        </div>
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full ${dotClass} ${isLive ? 'animate-pulse' : ''}`} />
      )}
      <BrandText>{label}</BrandText>
    </div>
  );
};

export default LiveCounter;
