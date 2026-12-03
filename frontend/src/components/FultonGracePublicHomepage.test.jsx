import { act } from 'react';
import { createRoot } from 'react-dom/client';
import FultonGracePublicHomepage from './FultonGracePublicHomepage';

test('restored Fulton Grace homepage keeps samples, information and the existing sign-in action', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const onSignIn = jest.fn();
  try {
    await act(async () => root.render(<FultonGracePublicHomepage org={{ office_hours_label: 'Tuesday, 9 AM Central' }} onSignIn={onSignIn} />));
    expect(host.querySelectorAll('[data-testid="fulton-grace-sample-agent"]')).toHaveLength(4);
    expect(host.querySelectorAll('[data-testid="fulton-grace-sample-leader-row"]')).toHaveLength(3);
    expect(host.querySelector('[data-testid="fulton-grace-preview-timer"]').textContent).toBe('52:10 · Focus');
    const hero = host.querySelector('[data-testid="fulton-grace-hero-room"]');
    expect(hero.firstElementChild.className).toContain('bg-[#032C66]');
    for (const tile of hero.querySelectorAll('[data-testid="fulton-grace-sample-agent"]')) {
      expect(tile.className).toContain('bg-[#0A4296]');
      expect(tile.firstElementChild.className).toContain('bg-[#2364B4]');
    }
    expect(hero.querySelector('figcaption').className).toContain('text-[var(--ink-2)]');
    // The shared avatars below the hero retain their original treatment.
    expect(host.querySelector('[data-testid="fulton-grace-step-03"] [aria-hidden="true"]').className).toContain('bg-[#043B87]');
    expect(host.querySelector('[data-testid="fulton-grace-sample-leader-row"] [aria-hidden="true"]').className).toContain('bg-[#043B87]');
    for (const text of ['Call back 5 expired listings', "Follow up with Saturday's open-house leads", 'Prep the Lincoln Park CMA', 'Update 10 CRM contacts', '75:00', 'How it works', 'Agent follow-through', 'Product preview · sample agents, not live activity', 'Sample leadership view · sample agents, not live data']) {
      expect(host.textContent).toContain(text);
    }
    expect(host.querySelector('[data-testid="fulton-grace-office-hours"]').textContent).toBe('Office hours: Tuesday, 9 AM Central');
    expect(host.querySelector('main').style.getPropertyValue('--app-action')).toBe('#043B87');
    expect(host.querySelectorAll('img:not([alt])')).toHaveLength(0);
    const badge = host.querySelector('[data-testid="powered-by-upsprint"] a');
    expect(badge.getAttribute('href')).toBe('https://upsprint.io');
    await act(async () => host.querySelector('[data-testid="button-public-entry-action"]').click());
    expect(onSignIn).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
