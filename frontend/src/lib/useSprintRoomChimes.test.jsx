import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useSprintRoomChimes } from './useSprintRoomChimes';
import { playSprintChime } from './sprintChimes';

jest.mock('./sprintChimes', () => ({ playSprintChime: jest.fn(), unlockSprintAudio: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;
function Probe(props) {
  useSprintRoomChimes(props.active, props.focus, props.end);
  return null;
}
test('timed Rooms cue both phases once; joining a recovery or untimed Room does not ring', async () => {
  jest.useFakeTimers();
  const root = createRoot(document.createElement('div'));
  const now = Date.now();
  await act(async () => root.render(<Probe active focus={new Date(now + 1000).toISOString()} end={new Date(now + 3000).toISOString()} />));
  await act(async () => jest.advanceTimersByTime(1000));
  expect(playSprintChime.mock.calls).toEqual([['recovery']]);
  await act(async () => jest.advanceTimersByTime(2000));
  expect(playSprintChime.mock.calls).toEqual([['recovery'], ['complete']]);
  await act(async () => root.render(<Probe active focus={new Date(now - 1000).toISOString()} end={new Date(now - 500).toISOString()} />));
  await act(async () => jest.advanceTimersByTime(2000));
  expect(playSprintChime).toHaveBeenCalledTimes(2);
  await act(async () => root.render(<Probe active />));
  await act(async () => jest.advanceTimersByTime(2000));
  expect(playSprintChime).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount());
  jest.useRealTimers();
});
