import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProfileCompletionSection from './ProfileCompletionSection';

const response = (payload, ok = true) => ({ ok, json: async () => payload });

test('incomplete profile questions render on the Profile page instead of blocking app entry', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = global.fetch;
  const originalToken = localStorage.getItem('ultradia-token');
  localStorage.setItem('ultradia-token', 'test-token');
  global.fetch = jest.fn(async () => response({
    complete: false,
    fields: { first_name: '', last_name: '', occupation: '', timezone: 'UTC' },
  }));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<ProfileCompletionSection user={{ user_id: 'member-1' }} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[data-testid="profile-completion-section"]')).toBeTruthy();
    expect(host.textContent).toContain('A few details about you');
    expect(host.querySelector('input')).toBeTruthy();
  } finally {
    act(() => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    if (originalToken == null) localStorage.removeItem('ultradia-token');
    else localStorage.setItem('ultradia-token', originalToken);
  }
});
