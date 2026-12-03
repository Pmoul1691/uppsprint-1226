import { useCallback, useEffect, useRef, useState } from 'react';
import { useSprintRoom } from '../../contexts/SprintRoomContext';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';
import { FOCUS_ROOM as FULTON_GRACE_ROOM } from '../FultonGraceRooms';

// "Rooms now" on the one-screen Today. It reads the same always-on Room list
// as the Rooms tab and joins through the same provider, docked on Today.
const API_URL = process.env.REACT_APP_BACKEND_URL || '';

// On the Fulton Grace host the host's always-open room leads, even before the
// live list arrives. Elsewhere it's the member's busiest open room.
export const pickPrimaryRoom = (rooms, fultonGrace = false) => {
  const open = (rooms || []).filter((room) => !room.locked);
  if (fultonGrace) {
    return { ...FULTON_GRACE_ROOM, alwaysOpen: true, ...(open.find((room) => room.key === 'fulton-grace') || {}) };
  }
  if (!open.length) return null;
  return open.reduce((best, room) => (Number(room.occupancy || 0) > Number(best.occupancy || 0) ? room : best), open[0]);
};

const Faces = ({ people = [] }) => (
  <span className="flex -space-x-2" aria-hidden="true">
    {people.slice(0, 4).map((person, index) => (
      person.picture
        ? <img key={index} src={person.picture} alt="" className="h-7 w-7 rounded-full border-2 border-[var(--surface)] object-cover" />
        : <span key={index} className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--section-tint)] text-[11px] font-semibold text-[var(--ink)]">{String(person.name || '?').charAt(0).toUpperCase()}</span>
    ))}
  </span>
);

// Phase 3: `expanded`/`onToggleExpanded` let ?panel=rooms control "More rooms",
// and `dockRoomKey`/`onDockRoomChange` keep ?room=<key> in step with the
// Room docked on Today so Back and refresh bring it back.
export default function TodayRoomsNow({ onPrimaryRoom, expanded: expandedProp, onToggleExpanded, dockRoomKey = null, onDockRoomChange }) {
  const { openLiveRoom, step, liveKey } = useSprintRoom();
  const [rooms, setRooms] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [expandedLocal, setExpandedLocal] = useState(false);
  const controlled = typeof onToggleExpanded === 'function';
  const expanded = controlled ? Boolean(expandedProp) : expandedLocal;
  const toggle = () => (controlled ? onToggleExpanded() : setExpandedLocal((open) => !open));
  const autoJoined = useRef(null);
  const wasLive = useRef(false);
  const fultonGrace = isFultonGraceHost();

  const load = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const token = localStorage.getItem('ultradia-token');
    if (!token) { setLoaded(true); return; }
    try {
      const response = await fetch(`${API_URL}/api/live-rooms`, { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const data = await response.json();
        setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch (_) { /* the panel stays quiet when the list can't load */ }
    finally { setLoaded(true); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  // Refresh the counts when this member joins or leaves.
  useEffect(() => { if (step === 'live' || step === 'inactive') load(); }, [step, load]);

  // ?room=<key>: join that Room docked on Today, once per key.
  useEffect(() => {
    if (!dockRoomKey || !loaded || autoJoined.current === dockRoomKey) return;
    if (step === 'live' && liveKey === dockRoomKey) { autoJoined.current = dockRoomKey; return; }
    if (step === 'entering' || step === 'live') return;
    const candidates = fultonGrace ? [pickPrimaryRoom(rooms, true), ...rooms] : rooms;
    const target = candidates.find((room) => room && room.key === dockRoomKey && !room.locked);
    if (!target) return;
    autoJoined.current = dockRoomKey;
    openLiveRoom(target, { enterNow: true, dock: 'today' });
  }, [dockRoomKey, loaded, rooms, step, liveKey, fultonGrace, openLiveRoom]);

  // Keep ?room in step with the docked Room.
  useEffect(() => {
    if (!onDockRoomChange) return;
    if (step === 'live' && liveKey) {
      wasLive.current = true;
      if (liveKey !== dockRoomKey) { autoJoined.current = liveKey; onDockRoomChange(liveKey); }
    } else if (step === 'inactive' && wasLive.current) {
      wasLive.current = false;
      if (dockRoomKey) onDockRoomChange(null);
    }
  }, [step, liveKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const primary = pickPrimaryRoom(rooms, fultonGrace);
  useEffect(() => { onPrimaryRoom?.(primary); }, [primary?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Never an empty box: nothing shows until there is a real room to offer.
  if (!primary || (!loaded && !fultonGrace)) return null;

  const inRoom = (room) => step === 'live' && liveKey === room.key;
  const busy = step === 'entering';
  const join = (room) => openLiveRoom(room, { enterNow: true, dock: 'today' });
  const others = fultonGrace ? [] : rooms.filter((room) => room.key !== primary.key && !room.locked);

  const row = (room, testId) => {
    const count = Number(room.occupancy || 0);
    return (
      <div className="flex items-center gap-3" data-testid={testId}>
        <Faces people={room.occupants} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[var(--ink)]">{room.name}</p>
          <p className="text-xs text-[var(--text-secondary)]">{[
            room.alwaysOpen ? 'Open 24 hours' : null,
            inRoom(room) ? (count > 1 ? `You and ${count - 1} more` : 'You’re here') : count === 0 ? (room.alwaysOpen ? null : 'Open now. Be the first in.') : `${count} here now`,
          ].filter(Boolean).join(' · ')}</p>
        </div>
        {inRoom(room) ? (
          <span className="shrink-0 text-sm font-semibold text-[var(--text-secondary)]">You’re in</span>
        ) : (
          <button type="button" onClick={() => join(room)} disabled={busy} className="min-h-11 shrink-0 rounded-full border border-[var(--ink)] px-4 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] disabled:opacity-50" data-testid={`${testId}-join`}>
            Join
          </button>
        )}
      </div>
    );
  };

  return (
    <section className="rounded-2xl border border-[var(--border-light)] px-4 py-3" aria-label="Rooms now" data-testid="today-rooms-now">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">Rooms now</p>
      {row(primary, 'today-rooms-now-primary')}
      {controlled ? (
        // ?panel=rooms: the full Rooms list (open and scheduled, Join and
        // Create) expands in place on Today, below the timer.
        <button type="button" aria-expanded={expanded} aria-controls="today-panel-rooms" onClick={toggle} className="mt-2 min-h-11 text-xs font-semibold text-[var(--text-secondary)] underline underline-offset-4" data-testid="today-rooms-now-more">
          {expanded ? 'Hide rooms' : 'More rooms'}
        </button>
      ) : others.length > 0 && (
        <>
          {expanded && <div id="today-rooms-now-more-list" className="mt-3 space-y-3 border-t border-[var(--border-light)] pt-3" data-testid="today-rooms-now-more-list">
            {others.map((room) => <div key={room.key}>{row(room, `today-rooms-now-${room.key}`)}</div>)}
          </div>}
          <button type="button" aria-expanded={expanded} aria-controls="today-rooms-now-more-list" onClick={toggle} className="mt-2 min-h-11 text-xs font-semibold text-[var(--text-secondary)] underline underline-offset-4" data-testid="today-rooms-now-more">
            {expanded ? 'Fewer rooms' : 'More rooms'}
          </button>
        </>
      )}
    </section>
  );
}
