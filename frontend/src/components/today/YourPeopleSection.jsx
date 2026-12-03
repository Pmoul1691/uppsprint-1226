import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSprintRoom } from '@/contexts/SprintRoomContext';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import { authFetch } from '@/lib/queryClient';
import { createConversation, sendConversationMessage } from '@/lib/memberMessages';
import { YourPeopleRow } from './YourPeopleRow';
import { liveRoomInvitePath } from '@/lib/roomInvite';

export default function YourPeopleSection({ onInvite }) {
  const selection = useRoomTaskSelection();
  const { openLiveRoom } = useSprintRoom();
  const location = useLocation();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [status, setStatus] = useState('');
  const alive = useRef(false);
  const busy = useRef(false);
  const token = localStorage.getItem('ultradia-token');
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    const load = async () => {
      try {
        const result = await authFetch('/api/member-messages/your-people', { signal: controller.signal });
        if (!controller.signal.aborted) { setData(result); setError(''); }
      } catch {
        if (!controller.signal.aborted) {
          setData({ people: [] }); setError('Your people could not be refreshed. Try again shortly.');
        }
      }
    };
    setData(null); setError(''); setStatus('');
    load();
    const interval = setInterval(load, 30000);
    return () => { alive.current = false; controller.abort(); clearInterval(interval); };
  }, [selection?.ownerId, token]);
  const message = (person) => {
    selection?.chooseRecipient(person);
    const params = new URLSearchParams(location.search);
    params.set('sheet', 'messages');
    navigate(`${location.pathname}?${params}`, { state: { todayOverlay: true } });
  };
  const sprint = async (person) => {
    if (busy.current) return;
    busy.current = true; setBusyId(person.user_id); setStatus('');
    const current = () => alive.current && localStorage.getItem('ultradia-token') === token;
    try {
      const catalogue = await authFetch('/api/live-rooms');
      if (!current()) return;
      const room = catalogue?.rooms?.find((item) => item.key === data?.room_key);
      if (!room) throw new Error('That Room is unavailable right now.');
      const conversation = await createConversation(person.user_id);
      if (!current()) return;
      const link = `${window.location.origin}${liveRoomInvitePath(room.key)}`;
      const sent = await sendConversationMessage(conversation.conversation_id,
        `Sprint with me in ${room.name || 'our Room'}: ${link}`);
      if (!current()) return;
      setStatus(sent?.message?.delivery_state === 'queued'
        ? "Invite sent. They'll see it in Recovery." : 'Invite sent.');
      await openLiveRoom(room, { enterNow: true, dock: 'today' });
    } catch (err) {
      if (current()) setStatus(err.message || 'The invite could not be sent. Please try again.');
    } finally {
      busy.current = false;
      if (current()) setBusyId(null);
    }
  };
  return <YourPeopleRow people={data?.people || []} loading={data === null}
    error={error} busyId={busyId} status={status} onSprint={sprint}
    onMessage={message} onInvite={onInvite} />;
}
