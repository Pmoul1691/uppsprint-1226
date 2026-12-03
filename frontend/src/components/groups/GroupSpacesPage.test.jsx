import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroupSpacesPage from './GroupSpacesPage';

const mockNavigate = jest.fn();
jest.mock('@/contexts/SprintRoomContext', () => ({
  useSprintRoom: () => ({ active: false, externalSession: null, openLiveRoom: jest.fn() }),
}));
let mockParams = {};
let mockSearch = '';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
  useNavigate: () => mockNavigate,
  useParams: () => mockParams,
  useSearchParams: () => [new URLSearchParams(mockSearch), jest.fn()],
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

test('Sober direct entry shows a code-free join, then loads the real member workspace', async () => {
  const spaceId = 'group_space_sober-productivity-group';
  mockParams = { spaceId };
  let joined = false;
  const space = { space_id: spaceId, name: 'Sober Founders', is_member: true };
  global.fetch = jest.fn(async (url, options) => {
    if (String(url).endsWith('/join')) {
      expect(options.method).toBe('POST');
      joined = true;
      return { ok: true, json: async () => ({ ok: true, space_id: spaceId }) };
    }
    if (String(url).endsWith('/week')) return {
      ok: true, json: async () => ({
        space, is_member: true, can_manage: false,
        week: { start: '2026-10-26', is_current: true }, members: [], my_commitments: [],
      }),
    };
    return { ok: true, json: async () => ({ spaces: joined ? [space] : [], can_setup: false }) };
  });
  const renderWorkspace = jest.fn(() => <div data-testid="member-workspace" />);
  const refreshUser = jest.fn(async () => {
    expect(joined).toBe(true);
    expect(renderWorkspace).not.toHaveBeenCalled();
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<GroupSpacesPage user={{ id: 'sober-new-member' }} renderWorkspace={renderWorkspace} onUserRefresh={refreshUser} />); await flush(); });
  expect(container.querySelector('[data-testid="group-space-link-join"]')).not.toBeNull();
  expect(container.textContent).toContain('Join Sober Founders');
  expect(container.textContent).toContain('free Pro access with no expiration');
  expect(container.textContent).toContain('No member code needed');
  expect(container.querySelector('[data-testid="group-space-week-error"]')).toBeNull();
  expect(renderWorkspace).not.toHaveBeenCalled();
  await act(async () => { container.querySelector('[data-testid="button-join-by-link"]').click(); await flush(); });
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-testid="member-workspace"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="group-space-link-join"]')).toBeNull();
  await act(async () => root.unmount());
});

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  jest.restoreAllMocks();
  mockNavigate.mockReset();
  mockParams = {};
  mockSearch = '';
});

test('an unknown direct space route exits cleanly when the account has no spaces', async () => {
  mockParams = { spaceId: 'missing-space' };
  localStorage.setItem('ultradia-token', 'member-token');
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true,
    json: async () => ({ spaces: [], can_setup: false }),
  }));

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'member-1' }} />);
    await flush();
  });

  expect(container.querySelector('[data-testid="group-space-week-error"]')).not.toBeNull();
  expect(container.textContent).toContain('This room is not available to your account.');
  expect(container.querySelector('[data-testid="link-exit-inaccessible-space"]')).not.toBeNull();
  expect(fetch.mock.calls.some(([url]) => String(url).includes('/week'))).toBe(false);
  await act(async () => root.unmount());
});

test('authorized members receive the named workspace surface and weekly content through the render prop', async () => {
  mockParams = { spaceId: 'rg-space' };
  global.fetch = jest.fn((url) => {
    if (String(url).endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'rg-space', organization_id: 'org-rg', name: 'RG Group', is_member: true }], can_setup: false }),
    });
    if (String(url).includes('/api/group-spaces/rg-space/week')) return Promise.resolve({
      ok: true,
      json: async () => ({
        space: { space_id: 'rg-space', organization_id: 'org-rg', name: 'RG Group' },
        week: { start: '2026-06-01', end: '2026-06-08', is_current: true },
        is_member: true,
        can_manage: false,
        members: [],
        my_commitments: [],
      }),
    });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
  const renderWorkspace = jest.fn(({ workspace }) => (
    <div data-testid="rendered-workspace" data-workspace-name={workspace.name} />
  ));

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'rg-member' }} renderWorkspace={renderWorkspace} />);
    await flush();
  });

  expect(renderWorkspace).toHaveBeenCalledTimes(1);
  const renderedProps = renderWorkspace.mock.calls[0][0];
  expect(renderedProps.workspace).toEqual({
    name: 'RG Group',
    space_id: 'rg-space',
    organization_id: 'org-rg',
    spacesHref: '/group-spaces',
    progressHref: '#shared-progress',
  });
  const containsProgress = element => Boolean(element?.props?.spaceId === 'rg-space'
    || React.Children.toArray(element?.props?.children).some(containsProgress));
  expect(containsProgress(renderedProps.workspaceContent)).toBe(true);
  expect(container.querySelector('[data-testid="rendered-workspace"]').getAttribute('data-workspace-name')).toBe('RG Group');
  expect(container.querySelector('[data-testid="group-spaces-page"]')).toBeNull();
  await act(async () => root.unmount());
});

test('workspace render prop is not called for a server-reported nonmember', async () => {
  mockParams = { spaceId: 'rg-space' };
  global.fetch = jest.fn((url) => {
    if (String(url).endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'rg-space', name: 'RG Group', is_member: false }], can_setup: false }),
    });
    if (String(url).includes('/api/group-spaces/rg-space/week')) return Promise.resolve({
      ok: true,
      json: async () => ({
        space: { space_id: 'rg-space', name: 'RG Group' },
        week: { start: '2026-06-01', end: '2026-06-08', is_current: true },
        is_member: false,
        can_manage: false,
        members: [],
      }),
    });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
  const renderWorkspace = jest.fn(() => <div data-testid="rendered-workspace" />);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'not-a-member' }} renderWorkspace={renderWorkspace} />);
    await flush();
  });

  expect(renderWorkspace).not.toHaveBeenCalled();
  expect(container.querySelector('[data-testid="group-space-not-member"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="rendered-workspace"]')).toBeNull();
  await act(async () => root.unmount());
});

test('coach walkthrough moves from group-space selection into that space shared progress', async () => {
  mockSearch = '?walkthrough=spaces';
  localStorage.setItem('ultradia-token', 'coach-token');
  global.fetch = jest.fn((url) => {
    if (String(url).endsWith('/api/walkthrough')) return Promise.resolve({
      ok: true,
      json: async () => ({ role: 'coach', status: 'new', eligible: true, version: 1 }),
    });
    if (String(url).endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'space-1', name: 'Studio Team', is_member: true }], can_setup: false }),
    });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'coach-1' }} />);
    await flush();
  });

  expect(container.querySelector('[data-testid="coach-walkthrough-callout"]').textContent).toContain('Choose a room');
  expect(container.querySelector('[data-testid="link-group-space-space-1"]').getAttribute('href'))
    .toBe('/group-spaces/space-1?walkthrough=progress');
  await act(async () => root.unmount());
});

test('shared progress step advances to workspace controls only when this space authorizes management', async () => {
  mockParams = { spaceId: 'space-1' };
  mockSearch = '?walkthrough=progress';
  localStorage.setItem('ultradia-token', 'coach-token');
  global.fetch = jest.fn((url) => {
    if (String(url).endsWith('/api/walkthrough')) return Promise.resolve({
      ok: true,
      json: async () => ({ role: 'leader', status: 'completed', eligible: false, version: 1 }),
    });
    if (String(url).endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'space-1', name: 'Studio Team', is_member: true }], can_setup: true }),
    });
    if (String(url).endsWith('/api/group-spaces/space-1/week')) return Promise.resolve({
      ok: true,
      json: async () => ({
        space: { space_id: 'space-1', name: 'Studio Team' },
        week: { start: '2026-06-01', end: '2026-06-08', is_current: true },
        is_member: true,
        can_manage: true,
        members: [],
      }),
    });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'leader-1' }} />);
    await flush();
  });
  expect(container.querySelector('[data-testid="coach-walkthrough-callout"]').textContent).toContain('Review shared progress');
  expect(container.textContent).toContain('Next: workspace tools');
  await act(async () => { container.querySelector('[data-testid="walkthrough-next"]').click(); });
  expect(mockNavigate).toHaveBeenCalledWith('/group-spaces/space-1?walkthrough=admin');
  await act(async () => root.unmount());
});

test('server can_setup enables admin self-join without relying on a user role flag', async () => {
  mockParams = { spaceId: 'space-1' };
  localStorage.setItem('ultradia-token', 'admin-token');
  let isMember = false;
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'space-1', name: 'RG Group', is_member: isMember }], can_setup: true }),
    });
    if (url.endsWith('/api/group-spaces/space-1/week')) return Promise.resolve({
      ok: true,
      json: async () => ({
        space: { space_id: 'space-1', name: 'RG Group', timezone: 'Asia/Tokyo' },
        week: { start: '2026-06-01', end: '2026-06-08', timezone: 'Asia/Tokyo', is_current: true },
        members: [],
        my_commitments: [],
        can_manage: false,
        is_member: isMember,
      }),
    });
    if (url.endsWith('/api/group-spaces/space-1/join') && options.method === 'POST') {
      isMember = true;
      return Promise.resolve({ ok: true, json: async () => ({ is_member: true }) });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({ detail: 'Not found' }) });
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'admin-1', is_admin: true }} />);
    await flush();
  });
  expect(container.querySelector('[data-testid="button-join-space"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="group-space-share-panel"]')).toBeNull();
  expect(container.querySelector('[data-testid="text-week-range"]').textContent).toContain('Jun 1, 2026 to Jun 7, 2026');

  await act(async () => {
    container.querySelector('[data-testid="button-join-space"]').click();
    await flush();
  });
  expect(fetch.mock.calls.some(([url, options]) => String(url).endsWith('/api/group-spaces/space-1/join') && options.method === 'POST')).toBe(true);
  expect(container.querySelector('[data-testid="group-space-admin-join"]')).toBeNull();
  expect(container.querySelector('[data-testid="group-space-members"]')).not.toBeNull();
  await act(async () => root.unmount());
});

test('sharing failure leaves the own Commitment private and reports the backend error', async () => {
  mockParams = { spaceId: 'space-1' };
  localStorage.setItem('ultradia-token', 'member-token');
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/api/group-spaces')) return Promise.resolve({
      ok: true,
      json: async () => ({ spaces: [{ space_id: 'space-1', name: 'RG Group', is_member: true }], can_setup: false }),
    });
    if (url.endsWith('/api/group-spaces/space-1/week')) return Promise.resolve({
      ok: true,
      json: async () => ({
        space: { space_id: 'space-1', name: 'RG Group' },
        week: { start: '2026-06-01', end: '2026-06-08', is_current: true },
        members: [{ user_id: 'member-1', name: 'Riley', is_self: true, commitments: [] }],
        my_commitments: [{ id: 'commitment-1', title: 'Write a project brief', completed: false, shared: false }],
        can_manage: false,
        is_member: true,
      }),
    });
    if (url.endsWith('/commitments/commitment-1')) return Promise.resolve({
      ok: false,
      status: 503,
      json: async () => ({ detail: 'Sharing is temporarily unavailable.' }),
    });
    return Promise.resolve({ ok: false, status: 404, json: async () => ({ detail: 'Not found' }) });
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'member-1' }} />);
    await flush();
  });
  const shareToggle = container.querySelector('[data-testid="input-share-commitment-commitment-1"]');
  expect(shareToggle.checked).toBe(false);
  await act(async () => {
    shareToggle.click();
    await flush();
  });
  expect(container.querySelector('[data-testid="status-group-action-error"]').textContent).toContain('Sharing is temporarily unavailable.');
  expect(container.querySelector('[data-testid="input-share-commitment-commitment-1"]').checked).toBe(false);
  await act(async () => root.unmount());
});

test('redeems member codes as membership-only and navigates to its matching space', async () => {
  localStorage.setItem('ultradia-token', 'member-token');
  let listRequests = 0;
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/api/group-spaces')) {
      listRequests += 1;
      return Promise.resolve({
        ok: true,
        json: async () => ({
          spaces: listRequests > 1 ? [{ space_id: 'org-42', name: 'RG Group', is_member: true }] : [],
          can_setup: false,
        }),
      });
    }
    if (url.endsWith('/api/partner-organizations/codes/redeem')) {
      return Promise.resolve({ ok: true, json: async () => ({ organization_id: 'org-42' }) });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({ detail: 'Not found' }) });
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<GroupSpacesPage user={{ id: 'member-1' }} />);
    await flush();
  });

  const input = container.querySelector('[data-testid="input-member-code"]');
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    valueSetter.call(input, 'MEMBER-CODE');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => {
    container.querySelector('[data-testid="group-space-code-form"] form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
  });

  const redeemCall = fetch.mock.calls.find(([url]) => url.endsWith('/api/partner-organizations/codes/redeem'));
  expect(JSON.parse(redeemCall[1].body)).toEqual({ code: 'MEMBER-CODE', membership_only: true });
  expect(redeemCall[1].headers.Authorization).toBe('Bearer member-token');
  expect(mockNavigate).toHaveBeenCalledWith('/group-spaces/org-42');
  expect(container.textContent).toContain('Only Commitments you share appear in this room.');

  await act(async () => root.unmount());
});
