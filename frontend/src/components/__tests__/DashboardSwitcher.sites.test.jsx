import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DashboardSwitcher, { destinationHref } from '@/components/DashboardSwitcher';

jest.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/app' }) }));

const MASTER = { email: 'peter@1691inc.com' };
const SF_PATH = '/group-spaces/group_space_sober-productivity-group';
const dest = {
  upsprint: { key: 'upsprint', path: '/app' },
  admin: { key: 'admin', path: '/admin' },
  fultongrace: { key: 'fultongrace', origin: 'https://fultongrace.upsprint.io', path: '/app' },
  soberfounders: { key: 'soberfounders', origin: 'https://soberfounders.upsprint.io', path: SF_PATH },
};
const markup = (user) => renderToStaticMarkup(<DashboardSwitcher user={user} />);

test('master menu lists the partner sites with absolute links', () => {
  const html = markup(MASTER);
  for (const label of ['UpSprint', 'OneDay', 'Admin', 'Fulton Grace', 'Sober Founders']) {
    expect(html).toContain(label);
  }
  expect(html).toContain('href="/app"');
  expect(html).toContain('href="/oneday"');
  expect(html).toContain('href="https://fultongrace.upsprint.io/app"');
  expect(html).toContain(`href="https://soberfounders.upsprint.io${SF_PATH}"`);
});

test('on a partner site, main-site entries go back to upsprint.io', () => {
  expect(destinationHref(dest.upsprint, 'fultongrace')).toBe('https://upsprint.io/app');
  expect(destinationHref(dest.admin, 'soberfounders')).toBe('https://upsprint.io/admin');
  expect(destinationHref(dest.fultongrace, 'fultongrace')).toBe('/app');
  expect(destinationHref(dest.soberfounders, 'fultongrace')).toBe(`https://soberfounders.upsprint.io${SF_PATH}`);
  expect(destinationHref(dest.upsprint, 'main')).toBe('/app');
});

test('other accounts never see the menu', () => {
  expect(markup({ email: 'agent@fultongrace.com' })).toBe('');
});
