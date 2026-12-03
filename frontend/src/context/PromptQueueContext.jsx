import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PromptQueueContext from './promptQueueSlots';
import { useTimer } from './TimerContext';
import { useSprintRoom } from '@/contexts/SprintRoomContext';
import { DND_CHANGED_EVENT, isDndActive } from '@/lib/dnd';
import {
  PROMPT_PRIORITY, isDismissedToday, isQueueBlocked, markDismissedToday, pickActivePrompt,
} from '@/lib/promptQueue';

// App-wide prompt queue for the one-screen Today. When the flag is off the
// provider is disabled and every prompt keeps its old behavior. The hooks live
// in promptQueueSlots.js so prompts don't pull in the Room provider.

export function PromptQueueProvider({ enabled = false, userId = '', children }) {
  const { activeTask } = useTimer();
  const { step: roomStep, externalSession } = useSprintRoom();
  const [dnd, setDnd] = useState(isDndActive());
  const [requests, setRequests] = useState({});
  const [dismissed, setDismissed] = useState({});
  const seqRef = useRef(0);
  const currentRef = useRef(null);

  useEffect(() => {
    const sync = () => setDnd(isDndActive());
    window.addEventListener(DND_CHANGED_EVENT, sync);
    return () => window.removeEventListener(DND_CHANGED_EVENT, sync);
  }, []);

  useEffect(() => { setDismissed({}); }, [userId]);

  const blocked = isQueueBlocked({
    sprintActive: Boolean(activeTask),
    roomOpen: roomStep === 'live' || Boolean(externalSession),
    dnd,
  });

  const isDismissed = useCallback(
    (id) => Boolean(dismissed[id]) || isDismissedToday(userId, id),
    [dismissed, userId],
  );

  const active = enabled
    ? pickActivePrompt({ requests, blocked, current: currentRef.current, isDismissed })
    : null;
  currentRef.current = active;

  const request = useCallback((id) => {
    setRequests((previous) => (previous[id] ? previous : {
      ...previous,
      [id]: { priority: PROMPT_PRIORITY[id] ?? 100, seq: (seqRef.current += 1) },
    }));
  }, []);

  const withdraw = useCallback((id) => {
    setRequests((previous) => {
      if (!previous[id]) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);

  const dismiss = useCallback((id) => {
    markDismissedToday(userId, id);
    setDismissed((previous) => ({ ...previous, [id]: true }));
  }, [userId]);

  const value = useMemo(() => ({
    enabled, active, blocked, request, withdraw, dismiss, isDismissed,
  }), [enabled, active, blocked, request, withdraw, dismiss, isDismissed]);

  return <PromptQueueContext.Provider value={value}>{children}</PromptQueueContext.Provider>;
}

export { usePromptQueue, usePromptSlot } from './promptQueueSlots';
