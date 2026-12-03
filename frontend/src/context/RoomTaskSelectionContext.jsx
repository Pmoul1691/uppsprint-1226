import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { MEET_ROOM_LAYOUT, usePreviewFeatureFlag } from '@/lib/featureFlags';

const RoomTaskSelectionContext = createContext(null);

// A next-work choice is not a running Sprint. Keep it outside TimerContext so
// choosing work during recovery cannot rewrite a finished segment or its stats.
export function RoomTaskSelectionProvider({ ownerId, children }) {
  const owner = String(ownerId || '');
  const enabled = usePreviewFeatureFlag(MEET_ROOM_LAYOUT, owner);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [selection, setSelection] = useState(null);
  const [updates, setUpdates] = useState(null);
  const [recipient, setRecipient] = useState(null);
  const publisher = useRef(null);
  const [metadataFailure, setMetadataFailure] = useState(null);
  const registerPublisher = useCallback((fn) => {
    if (!owner || ownerRef.current !== owner) return () => {};
    const binding = { owner, fn };
    publisher.current = binding;
    return () => { if (publisher.current === binding) publisher.current = null; };
  }, [owner]);
  const setMetadataError = useCallback((message) => {
    if (owner && ownerRef.current === owner) setMetadataFailure({ owner, message });
  }, [owner]);
  const choose = useCallback((task, options) => {
    if (!owner || ownerRef.current !== owner) return;
    setSelection({ owner, task: task || null });
    if (options?.publishToRoom && publisher.current?.owner === owner) publisher.current.fn(task || null);
  }, [owner]);
  const noteChange = useCallback((task, kind) => {
    if (!owner || ownerRef.current !== owner) return;
    setUpdates((previous) => {
      const old = previous?.owner === owner ? previous : { seq: 0, changes: [] };
      const change = { seq: old.seq + 1, task, kind };
      return { owner, seq: change.seq, changes: [...old.changes, change].slice(-100) };
    });
  }, [owner]);
  const chooseRecipient = useCallback((person) => {
    if (owner && ownerRef.current === owner) setRecipient({ owner, person });
  }, [owner]);
  const task = selection?.owner === owner ? selection.task : null;
  const changes = updates?.owner === owner ? updates.changes : null;
  const messageTarget = recipient?.owner === owner && enabled ? recipient.person : null;
  const value = useMemo(() => ({ ownerId: owner, enabled, task: enabled ? task : null, choose,
    changes, noteChange, messageTarget, chooseRecipient, registerPublisher, setMetadataError,
    metadataError: enabled && metadataFailure?.owner === owner ? metadataFailure.message : '' }),
  [owner, enabled, task, choose, changes, noteChange, messageTarget, chooseRecipient,
    registerPublisher, setMetadataError, metadataFailure]);
  return <RoomTaskSelectionContext.Provider value={value}>{children}</RoomTaskSelectionContext.Provider>;
}

// Optional for existing isolated component consumers. Only preview-enabled
// callers use this state; the flag-OFF path retains its original selection.
export const useRoomTaskSelection = () => useContext(RoomTaskSelectionContext);

export function useRoomTaskChanges(setCommitments, setGoogleTasks) {
  const context = useRoomTaskSelection();
  const processed = useRef({ owner: '', seq: 0 });
  useEffect(() => {
    if (!context?.enabled || !context.changes?.length) return;
    if (processed.current.owner !== context.ownerId) processed.current = { owner: context.ownerId, seq: 0 };
    const changes = context.changes.filter((item) => item.seq > processed.current.seq);
    if (!changes.length) return;
    setCommitments((rows) => {
      let next = rows;
      changes.forEach(({ task, kind }) => {
        const exists = next.some((row) => String(row.id) === String(task.id));
        if (exists) next = next.map((row) => String(row.id) === String(task.id) ? { ...row, ...task } : row);
        else if (kind === 'create') next = [...next, task];
      });
      return next;
    });
    setGoogleTasks((rows) => rows.filter((row) => !changes.some(
      ({ task, kind }) => kind === 'done' && task.googleTaskId && row.id === task.googleTaskId)));
    processed.current.seq = changes[changes.length - 1].seq;
  }, [context, setCommitments, setGoogleTasks]);
}
