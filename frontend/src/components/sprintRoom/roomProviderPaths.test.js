import fs from 'fs';
import path from 'path';

test.each([
  ['shared-link rooms', '../RoomJoinPage.jsx'],
  ['legacy Sprint rooms', '../SprintRoomModal.jsx'],
  ['in-app rooms', '../../contexts/SprintRoomContext.jsx'],
])('%s provide controls, realtime features, and supported pop-out within LiveKit', (_label, relativePath) => {
  const source = fs.readFileSync(path.join(__dirname, relativePath), 'utf8');
  const liveKit = source.indexOf('<LiveKitRoom');
  const controls = source.indexOf('<RoomControlsProvider', liveKit);
  const realtime = source.indexOf('<RoomRealtimeProvider', controls);
  const pip = source.indexOf('<RoomPipController', realtime);
  const chrome = source.indexOf('<RoomChrome', pip);
  const closeKit = source.indexOf('</LiveKitRoom>', chrome);
  expect(liveKit).toBeGreaterThan(-1);
  expect(controls).toBeGreaterThan(liveKit);
  expect(realtime).toBeGreaterThan(controls);
  expect(pip).toBeGreaterThan(realtime);
  expect(chrome).toBeGreaterThan(pip);
  expect(closeKit).toBeGreaterThan(chrome);
});
