import { useEffect, useRef } from 'react';
import { playSprintChime, unlockSprintAudio } from './sprintChimes';

// Timed Rooms already use shared deadlines. Keep cues alive when the Room is
// minimized; an untimed meeting has no automatic phase cues.
export function useSprintRoomChimes(active, focusEndsAt, breakEndsAt) {
  const seen = useRef(new Set());
  useEffect(() => {
    if (!active) {
      seen.current.clear();
      return undefined;
    }
    const joinedAt = Date.now();
    const focusEnd = Date.parse(focusEndsAt || '');
    const breakEnd = Date.parse(breakEndsAt || '');
    const check = () => {
      const now = Date.now();
      const cues = [
        { kind: 'recovery', at: focusEnd },
        { kind: 'complete', at: breakEnd },
      ].filter(cue => Number.isFinite(cue.at) && cue.at >= joinedAt && cue.at <= now);
      const latest = cues[cues.length - 1];
      if (!latest) return;
      const key = `${latest.kind}:${latest.at}`;
      if (seen.current.has(key)) return;
      seen.current.add(key);
      if (seen.current.size > 12) seen.current.delete(seen.current.values().next().value);
      if (now - latest.at < 15000) playSprintChime(latest.kind);
    };
    document.addEventListener('pointerdown', unlockSprintAudio);
    document.addEventListener('keydown', unlockSprintAudio);
    document.addEventListener('visibilitychange', check);
    const interval = setInterval(check, 1000);
    return () => {
      clearInterval(interval);
      document.removeEventListener('pointerdown', unlockSprintAudio);
      document.removeEventListener('keydown', unlockSprintAudio);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, focusEndsAt, breakEndsAt]);
}
