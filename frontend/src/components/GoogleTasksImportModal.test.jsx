import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GoogleTasksImportModal, { GOOGLE_TASKS_AUTOCONNECT_KEY } from './GoogleTasksImportModal';

const response = (payload, status = 200) => ({ ok: status < 400, status, json: async () => payload });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const render = async (props, fetchMock) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.fetch = fetchMock;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(<GoogleTasksImportModal isOpen onClose={jest.fn()} {...props} />); await settle(); await settle(); });
  return { host, cleanup: () => { act(() => root.unmount()); host.remove(); } };
};

afterEach(() => { sessionStorage.clear(); });

test('auto-connect turns on two-way sync with the first list without a choice screen', async () => {
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/api/tasks/lists')) return response({ task_lists: [{ id: 'list-a', title: 'My Tasks' }, { id: 'list-b', title: 'Work' }] });
    if (url.endsWith('/api/tasks/sync-settings') && options.method === 'POST') return response({ initial_sync: { pulled: 2 } });
    if (url.endsWith('/api/tasks/sync-settings')) return response({ enabled: false });
    return response({});
  });
  const onImportComplete = jest.fn();
  const { cleanup } = await render({ autoConnect: 'resume', onImportComplete }, fetchMock);
  try {
    const post = fetchMock.mock.calls.find(([url, options]) => url.endsWith('/api/tasks/sync-settings') && options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ enabled: true, list_id: 'list-a' });
    expect(onImportComplete).toHaveBeenCalledWith(0);
  } finally { cleanup(); }
});

test('without auto-connect, the member still chooses a list first', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.endsWith('/api/tasks/lists')) return response({ task_lists: [{ id: 'list-a', title: 'My Tasks' }] });
    return response({ enabled: false });
  });
  const { cleanup } = await render({}, fetchMock);
  try {
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
  } finally { cleanup(); }
});

test('a resumed auto-connect that is still not connected shows Connect instead of redirecting again', async () => {
  const fetchMock = jest.fn(async () => response({ detail: 'Not connected' }, 400));
  const { host, cleanup } = await render({ autoConnect: 'resume' }, fetchMock);
  try {
    expect(host.querySelector('[data-testid="google-tasks-connect-btn"]')).not.toBeNull();
    expect(sessionStorage.getItem(GOOGLE_TASKS_AUTOCONNECT_KEY)).toBeNull();
  } finally { cleanup(); }
});
