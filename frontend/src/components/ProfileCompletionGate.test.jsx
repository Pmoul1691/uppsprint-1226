import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProfileCompletionGate from './ProfileCompletionGate';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('ProfileCompletionGate', () => {
  test('leaves profile enrichment until after a first Sprint', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ complete: false, has_completed_sprint: false, fields: {},
        google_prompt: { eligible: true, connected: false } }),
    });
    await act(async () => root.render(
      <ProfileCompletionGate user={{ id: 99 }}><div data-testid="first-sprint-ready">Start your first sprint</div></ProfileCompletionGate>
    ));
    await act(async () => {});
    expect(container.querySelector('[data-testid="first-sprint-ready"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="profile-completion-screen"]')).toBeNull();
    expect(container.querySelector('[data-testid="google-connect-encouragement"]')).toBeNull();
  });
  let root;
  let container;
  beforeEach(() => {
    global.fetch = jest.fn();
    window.history.replaceState({}, '', '/app');
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

  it('keeps the app usable when the profile request fails', async () => {
    fetch.mockRejectedValueOnce(new Error('offline'));
    await act(async () => root.render(<ProfileCompletionGate user={{ id: 7 }}><div data-testid="app-content">Home</div></ProfileCompletionGate>));
    expect(container.querySelector('[data-testid="app-content"]')).toBeTruthy();
    await act(async () => {});
    expect(container.querySelector('[data-testid="profile-completion-screen"]')).toBeNull();
  });

  it('saves a missing profile and cleans the force query', async () => {
    window.history.replaceState({}, '', '/app?complete-profile=1');
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ complete: false, fields: {} }) });
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ complete: true }) });
    await act(async () => root.render(<ProfileCompletionGate user={{ id: 8 }}><div>Home</div></ProfileCompletionGate>));
    await act(async () => {});
    const setInput = (id, value) => {
      const input = container.querySelector(`[data-testid="${id}"]`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    setInput('input-profile-first-name', 'Maya');
    setInput('input-profile-last-name', 'Chen');
    setInput('input-profile-role', 'Designer');
    const timezoneSelect = container.querySelector('[data-testid="input-profile-timezone"]');
    expect(Array.from(timezoneSelect.options).some((option) => option.value === 'Europe/London')).toBe(true);
    await act(async () => {
      timezoneSelect.value = 'Europe/London';
      timezoneSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => container.querySelector('[data-testid="button-profile-save"]').click());
    await act(async () => {});
    expect(container.querySelector('[data-testid="profile-completion-screen"]')).toBeNull();
    expect(window.location.search).toBe('');
    expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/profile/completion'), expect.objectContaining({ method: 'PUT' }));
    const payload = JSON.parse(fetch.mock.calls.at(-1)[1].body);
    expect(payload).toEqual(expect.objectContaining({
      first_name: 'Maya',
      last_name: 'Chen',
      occupation: 'Designer',
      timezone: 'Europe/London',
    }));
    expect(payload).not.toHaveProperty('role');
    expect(payload).not.toHaveProperty('profession');
  });

  it('encourages an eligible magic-link member to connect Google without blocking dismissal', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        complete: true,
        fields: {
          first_name: 'Maya',
          last_name: 'Chen',
          occupation: 'Designer',
          timezone: 'America/Chicago',
        },
        google_prompt: { eligible: true, connected: false },
      }),
    });
    await act(async () => root.render(<ProfileCompletionGate user={{ id: 9 }}><div data-testid="app-content">Home</div></ProfileCompletionGate>));
    await act(async () => {});
    const prompt = container.querySelector('[data-testid="google-connect-encouragement"]');
    expect(prompt).toBeTruthy();
    await act(async () => container.querySelector('[data-testid="button-google-maybe-later"]').click());
    expect(container.querySelector('[data-testid="app-content"]')).toBeTruthy();
    expect(Number(localStorage.getItem('upsprint-google-connect-dismissed:9'))).toBeGreaterThan(Date.now());
  });
});