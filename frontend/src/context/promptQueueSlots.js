import { createContext, useCallback, useContext, useEffect } from 'react';

const PromptQueueContext = createContext({ enabled: false });

export const usePromptQueue = () => useContext(PromptQueueContext);

const noop = () => {};

// A prompt asks for a turn while `wanted` is true. With the queue disabled the
// prompt behaves as before (shown whenever wanted).
export function usePromptSlot(id, wanted) {
  const queue = useContext(PromptQueueContext);
  const { enabled, request, withdraw } = queue;
  useEffect(() => {
    if (!enabled) return undefined;
    if (wanted) request(id);
    else withdraw(id);
    return undefined;
  }, [enabled, id, wanted, request, withdraw]);
  useEffect(() => () => { if (enabled) withdraw(id); }, [enabled, id, withdraw]);
  const dismiss = useCallback(() => { if (enabled) queue.dismiss(id); }, [enabled, id, queue]);
  if (!enabled) return { enabled: false, active: Boolean(wanted), dismiss: noop };
  return { enabled: true, active: Boolean(wanted) && queue.active === id, dismiss };
}


export default PromptQueueContext;
