import React from 'react';
import PersonalRoomTimer, { usePersonalRoomClock } from '../PersonalRoomTimer';
import { RoomSoloFocus } from './RoomSoloFocus';

export default function RoomSoloClockStage({ controls, invite }) {
  const value = usePersonalRoomClock();
  if (!value?.time || value.time.phase === 'ended') {
    return <section className="meet-solo-clock-loading"><PersonalRoomTimer />{controls}{invite}</section>;
  }
  return <RoomSoloFocus remaining={value.time.seconds} phase={value.time.phase}
    executeMin={value.clock?.focus_minutes || 75} recoverMin={15}
    currentTaskControls={controls} inviteControl={invite} />;
}
