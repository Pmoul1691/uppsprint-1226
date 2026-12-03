// Helpers for the "work in public" parts of Today: the Sprinting now strip,
// the Circle share switch, the free weekly room pass and calendar links.
import { useCallback, useEffect, useRef, useState } from 'react';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

export const authHeaders = (json = false) => {
  let token = null;
  try { token = localStorage.getItem('ultradia-token'); } catch (_) { token = null; }
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
};

export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

export const shareChoiceKey = (userId) => `upsprint-share-choice:${userId}`;

export const hasChosenShare = (userId) => {
  if (!userId) return true;
  try { return localStorage.getItem(shareChoiceKey(userId)) != null; } catch (_) { return true; }
};

export const recordShareChoice = (userId, value) => {
  if (!userId) return;
  try { localStorage.setItem(shareChoiceKey(userId), value ? 'on' : 'off'); } catch (_) { /* best effort */ }
};

// Normalizers: every fetch in Today may receive an unexpected payload shape
// (older backends, test mocks), so read each field defensively.
export const normalizeRooms = (data) => (Array.isArray(data?.rooms) ? data.rooms : [])
  .filter((room) => room && typeof room === 'object' && room.key);

export const normalizeCircle = (data) => {
  if (!data || typeof data !== 'object') return null;
  const hasMembers = Array.isArray(data.members);
  const hasShare = typeof data.share_intentions === 'boolean';
  if (!hasMembers && !hasShare) return null;
  return {
    shareIntentions: data.share_intentions === true,
    members: hasMembers ? data.members.filter((member) => member && typeof member === 'object') : [],
  };
};

export const normalizeRoomPass = (data) => {
  if (!data || typeof data !== 'object' || typeof data.available !== 'boolean') return null;
  return {
    pro: data.pro === true,
    available: data.available === true,
    resetsAt: typeof data.resets_at === 'string' ? data.resets_at : null,
  };
};

export const occupancyOf = (room) => {
  const value = Number(room?.occupancy);
  if (Number.isFinite(value) && value > 0) return value;
  return Array.isArray(room?.occupants) ? room.occupants.length : 0;
};

export const totalSprinting = (rooms) => rooms.reduce((sum, room) => sum + occupancyOf(room), 0);

export const busiestJoinableRoom = (rooms) => rooms
  .filter((room) => !room.locked && occupancyOf(room) > 0)
  .sort((a, b) => occupancyOf(b) - occupancyOf(a))[0] || null;

const latestIntention = (member) => {
  const items = Array.isArray(member?.intentions) ? member.intentions : [];
  const open = items.filter((item) => item && !item.result);
  const pool = open.length ? open : items;
  return [...pool].sort((a, b) => String(b?.started_at || '').localeCompare(String(a?.started_at || '')))[0] || null;
};

// Circle members focusing right now, with the shared finish line when there is one.
export const focusingCircleMembers = (members) => members
  .filter((member) => member.presence === 'focusing')
  .map((member) => {
    const item = latestIntention(member);
    const shared = item && item.intention_shared !== false && typeof item.intention === 'string' && item.intention.trim();
    return {
      id: String(member.user_id || member.name || ''),
      name: firstName(member.name),
      picture: member.avatar_url || null,
      intention: shared ? item.intention.trim() : null,
    };
  })
  .filter((member) => member.name);

export const stripFaces = (rooms, circleFocusing, limit = 6) => {
  const seen = new Set();
  const faces = [];
  const add = (name, picture) => {
    const first = firstName(name);
    if (!first) return;
    const key = `${first.toLowerCase()}|${picture || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    faces.push({ key, name: first, picture: picture || null });
  };
  circleFocusing.forEach((member) => add(member.name, member.picture));
  rooms.forEach((room) => (Array.isArray(room.occupants) ? room.occupants : [])
    .forEach((person) => add(person?.name, person?.picture)));
  return faces.slice(0, limit);
};

export const renewalWeekday = (resetsAt) => {
  if (!resetsAt) return '';
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return '';
  try { return date.toLocaleDateString([], { weekday: 'long' }); } catch (_) { return ''; }
};

const icsDate = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (value) => String(value || '')
  .replace(/\\/g, '\\\\')
  .replace(/;/g, '\\;')
  .replace(/,/g, '\\,')
  .replace(/\r?\n/g, '\\n');

export const ROOM_CALENDAR_MINUTES = 75;

export const buildRoomIcs = ({ name, startAt, url, now = new Date() }) => {
  const start = new Date(startAt);
  if (!startAt || Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + ROOM_CALENDAR_MINUTES * 60 * 1000);
  const title = name || 'UpSprint Room';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//UpSprint//Today//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:room-${icsDate(start)}-${icsText(title).replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'room'}@upsprint`,
    `DTSTAMP:${icsDate(now)}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(title)}`,
    ...(url ? [`URL:${url}`, `DESCRIPTION:${icsText(`Join the Room: ${url}`)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
};

export const icsHref = (ics) => `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;

export const icsFileName = (name) => `${String(name || 'upsprint-room').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'upsprint-room'}.ics`;

// GET a JSON endpoint, optionally polling while the page is visible.
// Failures are silent: `data` stays at the last good value (or null).
export const usePolledJson = (path, { enabled = true, intervalMs = 0 } = {}) => {
  const [data, setData] = useState(null);
  const mountedRef = useRef(true);
  const seqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    if (!enabled || !path) return;
    const seq = ++seqRef.current;
    try {
      const response = await fetch(`${API_URL}${path}`, { headers: authHeaders() });
      if (!response || !response.ok) {
        if (mountedRef.current && seq === seqRef.current) setData(null);
        return;
      }
      const body = await response.json().catch(() => null);
      if (mountedRef.current && seq === seqRef.current) setData(body);
    } catch (_) { /* fail silently */ }
  }, [enabled, path]);

  useEffect(() => {
    if (!enabled) {
      setData(null);
      return undefined;
    }
    load();
    if (!intervalMs) return undefined;
    const interval = window.setInterval(() => { if (!document.hidden) load(); }, intervalMs);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, intervalMs, load]);

  return { data, reload: load };
};

export const saveSharePreference = async (shareIntentions) => {
  const response = await fetch(`${API_URL}/api/circle-layer/preferences`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ share_intentions: Boolean(shareIntentions) }),
  });
  if (!response || !response.ok) throw new Error('Your Circle setting was not saved. Try again.');
  return response.json().catch(() => ({}));
};
