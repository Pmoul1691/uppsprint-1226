import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RGClassroom from './RGClassroom';

global.IS_REACT_ACT_ENVIRONMENT = true;

const lesson = {
  item_id: 'lesson-7',
  kind: 'lesson',
  title: 'Preparing for a first conversation',
  material_kind: 'document',
  position: 0,
  starts_at: null,
  ends_at: null,
  next_action: 'Write down two questions to ask',
  source_url: 'https://restricted.example/original',
  status: 'published',
  progress: { completed: false, commitment_id: null, acceptance: null, status: null },
};

const renderClassroom = async (response, apiRole = 'coach') => {
  const api = jest.fn(async (path) => path === '/classroom' ? response : null);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<RGClassroom api={api} context={{ role: apiRole, members: [{ user_id: 'm-1', name: 'Maya Chen' }] }} onStartSprint={jest.fn()} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { api, container, root };
};

afterEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

test('server role controls member actions and source URLs are never rendered', async () => {
  const { container, root } = await renderClassroom({
    can_manage: false,
    role: 'member',
    members: [],
    items: [lesson],
    participation: [],
  });

  expect(container.querySelector('[data-testid="classroom-complete-lesson-7"]')).toBeTruthy();
  expect(container.querySelector('[data-testid="classroom-add-lesson"]')).toBeNull();
  expect(container.textContent).toContain('Completion is the member’s own mark.');
  expect(container.textContent).not.toContain('https://restricted.example/original');

  await act(async () => root.unmount());
});

test('marking a lesson complete does not accept its suggested action', async () => {
  const { api, container, root } = await renderClassroom({
    can_manage: false,
    role: 'member',
    members: [],
    items: [lesson],
    participation: [],
  }, 'coach');

  await act(async () => {
    container.querySelector('[data-testid="classroom-complete-lesson-7"]').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  expect(api).toHaveBeenCalledWith('/classroom/items/lesson-7/complete', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ completed: true }),
  }));
  expect(api.mock.calls.some(([path]) => path.endsWith('/accept'))).toBe(false);
  await act(async () => root.unmount());
});

test('leaders only see participation and joins are not described as attendance', async () => {
  const { container, root } = await renderClassroom({
    can_manage: false,
    role: 'leader',
    members: [],
    items: [lesson],
    participation: [{ user_id: 'm-1', name: 'Maya Chen', assigned: true, completed: false, joined: true }],
  });

  expect(container.textContent).not.toContain(lesson.title);
  expect(container.textContent).toContain('Joined');
  expect(container.textContent).toContain('not verified attendance');
  expect(container.textContent).not.toContain('Attended');
  await act(async () => root.unmount());
});
