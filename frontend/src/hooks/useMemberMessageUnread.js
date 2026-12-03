import { useEffect, useRef, useState } from 'react';
import { useTimer } from '@/context/TimerContext';
import { useSprintRoom } from '@/contexts/SprintRoomContext';
import { getConversations, getNotificationPreferences } from '@/lib/memberMessages';

const POLL_MS = 60_000;
const RECOVERY_PHASES = ['break', 'recovery', 'closed', 'inactive'];

export default function useMemberMessageUnread() {
  // Header is also rendered in isolated navigation tests/story previews, so
  // keep the badge hook inert when the authenticated providers are absent.
  let timer = {};
  let room = {};
  let providersAvailable = true;
  try { timer = useTimer(); } catch { providersAvailable = false; }
  try { room = useSprintRoom(); } catch { providersAvailable = false; }
  const { isTimerRunning, timerPhase } = timer;
  const { active: roomActive, phase: roomPhase } = room;
  const activeFocus = (isTimerRunning && timerPhase === 'execution')
    || (roomActive && !RECOVERY_PHASES.includes(roomPhase));
  const [unread, setUnread] = useState(0);
  const [serverHeld, setServerHeld] = useState(false);
  const [probeAfterMs, setProbeAfterMs] = useState(null);
  const [probeRequested, setProbeRequested] = useState(false);
  const requestVersion = useRef(0);
  const wasLocallyFocused = useRef(activeFocus);

  useEffect(() => {
    const returnedFromFocus = wasLocallyFocused.current && !activeFocus;
    wasLocallyFocused.current = activeFocus;
    if (returnedFromFocus && serverHeld) setProbeRequested(true);
  }, [activeFocus, serverHeld]);

  useEffect(() => {
    if (!serverHeld) return undefined;
    const requestProbe = () => {
      if (!activeFocus && document.visibilityState === 'visible') setProbeRequested(true);
    };
    window.addEventListener('focus', requestProbe);
    document.addEventListener('visibilitychange', requestProbe);
    return () => {
      window.removeEventListener('focus', requestProbe);
      document.removeEventListener('visibilitychange', requestProbe);
    };
  }, [activeFocus, serverHeld]);

  useEffect(() => {
    const version = ++requestVersion.current;
    if (activeFocus || !providersAvailable) {
      setUnread(0);
      return undefined;
    }
    if (serverHeld) {
      if (probeRequested) {
        // A single probe only; regular polling is restored exclusively after a
        // successful non-held response.
      } else if (!Number.isFinite(probeAfterMs) || probeAfterMs <= 0) return undefined;
      else {
        const probe = window.setTimeout(() => setProbeRequested(true), probeAfterMs);
        return () => window.clearTimeout(probe);
      }
    }

    let cancelled = false;
    const isHeldProbe = serverHeld && probeRequested;
    const fetchUnread = async () => {
      try {
        const [data, preferenceData] = await Promise.all([
          getConversations(),
          getNotificationPreferences().catch(() => null),
        ]);
        if (!cancelled && requestVersion.current === version) {
          const rows = Array.isArray(data) ? data : (data?.conversations || []);
          if (data?.focus_held) {
            setUnread(0);
            setServerHeld(true);
            setProbeRequested(false);
            const retrySeconds = Number(data.retry_after_seconds || data.retry_after);
            setProbeAfterMs(Number.isFinite(retrySeconds) && retrySeconds > 0 ? retrySeconds * 1000 : null);
            return;
          }
          const preferences = preferenceData?.preferences || preferenceData || {};
          if (preferences.member_messages === false) {
            setUnread(0);
          } else {
            setUnread(rows.reduce((total, row) => total + (row.muted ? 0 : Number(row.unread_count || 0)), 0));
          }
          setServerHeld(false);
          setProbeRequested(false);
          setProbeAfterMs(null);
        }
      } catch {
        // Messaging is deliberately silent in the global navigation.
        // A failed held probe is not permission to resume polling. Reset it so
        // a later recovery/visibility event can request one fresh probe.
        if (!cancelled && isHeldProbe && requestVersion.current === version) {
          setProbeRequested(false);
        }
      }
    };
    fetchUnread();
    // While server-held, this effect is deliberately a single probe. Even if
    // it succeeds, let the state transition to serverHeld=false mount a NEW
    // effect before regular polling resumes.
    if (isHeldProbe) return () => { cancelled = true; };
    const interval = window.setInterval(fetchUnread, POLL_MS);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [activeFocus, providersAvailable, serverHeld, probeAfterMs, probeRequested]);

  return activeFocus || serverHeld ? 0 : unread;
}