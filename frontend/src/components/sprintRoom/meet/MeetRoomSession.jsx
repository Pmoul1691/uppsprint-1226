import React from 'react';
import { MeetRoomChrome } from './MeetRoomChrome';
import useRoomCommitments from './useRoomCommitments';
import { PersonalRoomClockProvider } from '../PersonalRoomTimer';

// Mounted only after the restricted preview grant. Legacy Rooms do not mount
// the new selection controller or make its additional data requests.
export default function MeetRoomSession(props) {
  return <PersonalRoomClockProvider roomId={props.roomId} ritualToken={props.ritualToken}>
    <MeetRoomTaskController {...props} />
  </PersonalRoomClockProvider>;
}

function MeetRoomTaskController(props) {
  const commitmentController = useRoomCommitments(props.userId);
  return <MeetRoomChrome {...props} commitmentController={commitmentController} />;
}
