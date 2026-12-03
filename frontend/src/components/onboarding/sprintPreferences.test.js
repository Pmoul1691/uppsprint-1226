import { readSprintPreferences, saveSprintPreferences } from './sprintPreferences';

afterEach(() => { localStorage.clear(); jest.restoreAllMocks(); });

test('restores only supported duration and work mode for the same member', () => {
  saveSprintPreferences('member-a', { duration: 20, workMode: 'community', roomId: 'never-store' });
  expect(readSprintPreferences('member-a')).toEqual({ duration: 20, workMode: 'community' });
  expect(readSprintPreferences('member-b')).toEqual({ duration: 75, workMode: 'alone' });
  expect(localStorage.getItem('upsprint-sprint-preferences:member-a')).not.toContain('never-store');
});

test('missing identity, invalid values, and corrupt storage use safe defaults', () => {
  saveSprintPreferences(null, { duration: 20, workMode: 'invite' });
  expect(localStorage.length).toBe(0);
  localStorage.setItem('upsprint-sprint-preferences:bad', '{');
  expect(readSprintPreferences('bad')).toEqual({ duration: 75, workMode: 'alone' });
  localStorage.setItem('upsprint-sprint-preferences:bad', JSON.stringify({ duration: 999, workMode: 'auto-join' }));
  expect(readSprintPreferences('bad')).toEqual({ duration: 75, workMode: 'alone' });
});

test('unavailable storage never blocks setup or starting', () => {
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
  expect(readSprintPreferences('member')).toEqual({ duration: 75, workMode: 'alone' });
  expect(() => saveSprintPreferences('member', { duration: 45, workMode: 'invite' })).not.toThrow();
});
