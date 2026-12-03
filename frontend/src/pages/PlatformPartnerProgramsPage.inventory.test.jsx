import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { authFetch } from '@/lib/queryClient';
import PlatformPartnerProgramsPage from './PlatformPartnerProgramsPage';

jest.mock('@/lib/queryClient', () => ({ authFetch: jest.fn() }));
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useSearchParams: () => [new URLSearchParams('organization=partner_org_fulton_grace')],
}));
jest.mock('./PartnerAdminWorkspace', () => ({ __esModule: true,
  default: ({ org }) => <div data-testid="existing-partner-workspace">{org.organization_id}</div>,
}));
let host, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  jest.clearAllMocks();
});
const show = async isAdmin => {
  await act(async () => {
    root.render(<PlatformPartnerProgramsPage user={{ is_admin: isAdmin }} />);
  });
};

test('inventory management links open the existing organization workspace', async () => {
  authFetch.mockResolvedValue({ organizations: [{
    organization_id: 'partner_org_fulton_grace', slug: 'fulton-grace', name: 'Fulton Grace',
  }] });
  await show(true);
  expect(host.querySelector('[data-testid="existing-partner-workspace"]').textContent).toBe('partner_org_fulton_grace');
  expect(host.querySelector('a').getAttribute('href')).toBe('/admin');
  expect(host.querySelector('form')).toBeNull();
});

test('the organization query cannot open the workspace for a non-admin', async () => {
  await show(false);
  expect(host.textContent).toContain('Platform access required');
  expect(host.querySelector('[data-testid="existing-partner-workspace"]')).toBeNull();
  expect(authFetch).not.toHaveBeenCalled();
});
