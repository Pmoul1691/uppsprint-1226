import { liveRoomInvitePath } from './roomInvite';
test('a native Room invite survives the existing signed-in and signed-out paths', () => {
  const url = new URL(liveRoomInvitePath('fulton-grace'), 'https://fultongrace.upsprint.io');
  expect(url.pathname).toBe('/login');
  expect(url.searchParams.get('room')).toBe('fulton-grace');
  expect(url.searchParams.get('redirect')).toBe('/home?room=fulton-grace');
});
test('a Room key cannot inject another destination or an external redirect', () => {
  const key = 'a&redirect=https://example.test';
  const url = new URL(liveRoomInvitePath(key), 'https://upsprint.io');
  expect(url.searchParams.get('room')).toBe(key);
  expect(url.searchParams.getAll('redirect')).toHaveLength(1);
  expect(url.searchParams.get('redirect')).toBe('/home?room=a%26redirect%3Dhttps%3A%2F%2Fexample.test');
});
