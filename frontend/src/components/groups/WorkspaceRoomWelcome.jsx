import { useEffect, useRef } from 'react';
import { useSprintRoom } from '@/contexts/SprintRoomContext';
import { Stage1Button } from '@/components/shared/Stage1Components';

export default function WorkspaceRoomWelcome({ user, configuration }) {
  const { active, externalSession, openLiveRoom } = useSprintRoom();
  const attempted = useRef(new Set());
  const userId = user?.user_id || user?.id;
  const room = configuration?.room;
  const welcomePrefix = configuration?.welcomePrefix;
  useEffect(() => {
    if (!userId || !room || !welcomePrefix || attempted.current.has(userId)) return;
    attempted.current.add(userId);
    // Never replace an active Room or reopen one the member closed this session.
    if (active || externalSession) return;
    try {
      const key = welcomePrefix + userId;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, 'true');
    } catch { /* The per-account in-memory guard still applies. */ }
    openLiveRoom(room);
  }, [userId, active, externalSession, openLiveRoom, room, welcomePrefix]);
  if (!room) return null;
  return <section className="mb-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="workspace-room-welcome">
    <h2 className="font-display text-xl font-semibold leading-7">Your Room</h2>
    <p className="mt-2 text-sm leading-5 text-[var(--ink-2)]">Choose what you'll finish, then join the Room. Your camera and microphone start off.</p>
    <Stage1Button disabled={active || Boolean(externalSession)} onClick={() => openLiveRoom(room)}
      data-testid="button-open-workspace-room" className="mt-4">
      Open Room
    </Stage1Button>
  </section>;
}
