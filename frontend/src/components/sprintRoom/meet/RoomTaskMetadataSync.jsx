import { useEffect, useRef } from 'react';
import { useConnectionState, useLocalParticipant } from '@livekit/components-react';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import { publishRoomTask } from '@/lib/roomTaskMetadata';

// Remains mounted in the existing LiveKit tree through dock/stage transitions.
// Only Today-originated choices use this bridge; Room controls publish after
// their existing timer transaction succeeds.
export default function RoomTaskMetadataSync() {
  const context = useRoomTaskSelection();
  const { localParticipant } = useLocalParticipant();
  const connection = useConnectionState();
  const task = useRef(context?.task);
  task.current = context?.task;
  const register = context?.registerPublisher;
  const setError = context?.setMetadataError;
  useEffect(() => {
    if (!register || !localParticipant || connection !== 'connected') return undefined;
    let cancelled = false;
    const publish = next => publishRoomTask(localParticipant, next).then(() => {
      if (!cancelled) setError('');
    }).catch(() => {
      if (!cancelled) setError("Selected here. Room status couldn't update; choose it again to retry.");
    });
    const unsubscribe = register(publish);
    if (task.current) publish(task.current);
    return () => { cancelled = true; unsubscribe(); };
  }, [register, setError, localParticipant, connection]);
  return null;
}
