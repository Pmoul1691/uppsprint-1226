import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FirstRunFlow from './FirstRunFlow';

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderFlow = async (status = {}, peek = {}, initialTaskName = '', partnerOrg = null) => {
  localStorage.setItem('ultradia-token', 'test-token');
  global.fetch = jest.fn((url) => {
    if (url.includes('/api/coaching/status')) return Promise.resolve({ ok: true, json: async () => status });
    if (url.includes('/api/live-rooms/peek')) return Promise.resolve({ ok: true, json: async () => peek });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onLaunch = jest.fn();
  const onJoinRoom = jest.fn();
  const onCreateInviteRoom = jest.fn(() => Promise.resolve());
  const onSkip = jest.fn();
  await act(async () => { root.render(<FirstRunFlow user={{ name: 'Avery Member' }} partnerOrg={partnerOrg} initialTaskName={initialTaskName} onLaunch={onLaunch} onSkip={onSkip} onJoinRoom={onJoinRoom} onCreateInviteRoom={onCreateInviteRoom} />); });
  return { container, root, onLaunch, onSkip, onJoinRoom, onCreateInviteRoom };
};

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  jest.restoreAllMocks();
});

test('asks new members inline and lets No continue to normal setup', async () => {
  const { container, root } = await renderFlow({ status: 'none' });
  await act(async () => {});
  expect(container.querySelector('[data-testid="coaching-client-question"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="coaching-client-question"]').closest('details').open).toBe(false);
  expect(container.querySelector('[data-testid="first-run-task-input"]')).not.toBeNull();
  await act(async () => { container.querySelector('[data-testid="coaching-answer-no"]').click(); });
  expect(container.querySelector('[data-testid="first-run-task-input"]')).not.toBeNull();
  await act(async () => { root.unmount(); });
});

test('skip remains available in the real Sprint setup and invokes the saved-choice handler', async () => {
  const { container, root, onSkip } = await renderFlow({ status: 'active' }, {}, 'Write the project brief');
  expect(container.querySelector('[data-testid="member-walkthrough-callout"]').textContent).toContain('Recovery is part of the fixed 75-minute rhythm');
  await act(async () => { container.querySelector('[data-testid="first-run-skip"]').click(); });
  expect(onSkip).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); });
});

test('submits a pending request without blocking setup', async () => {
  const { container, root } = await renderFlow({ status: 'none' });
  await act(async () => {});
  await act(async () => { container.querySelector('[data-testid="coaching-answer-yes"]').click(); });
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/coaching/status/request'), expect.objectContaining({ method: 'POST' }));
  expect(container.querySelector('[data-testid="coaching-request-confirmation"]').textContent).toContain('Peter will verify');
  expect(container.querySelector('[data-testid="first-run-task-input"]')).not.toBeNull();
  await act(async () => { root.unmount(); });
});

test('skips the question for an already active client', async () => {
  const { container, root } = await renderFlow({ status: 'active' });
  await act(async () => {});
  expect(container.querySelector('[data-testid="coaching-client-question"]')).toBeNull();
  expect(container.querySelector('[data-testid="first-run-task-input"]')).not.toBeNull();
  expect(container.textContent).toContain('Avery, choose your Commitment');
  await act(async () => { root.unmount(); });
});

test('Fulton Grace first-run flow shows the wide brokerage mark without changing its core setup', async () => {
  const partnerOrg = {
    name: 'Fulton Grace',
    logo_url: '/brands/fulton-grace-focus-logo.png',
    primary_color: '#043B87',
  };
  const { container, root } = await renderFlow({ status: 'active' }, {}, '', partnerOrg);
  expect(container.querySelector('[data-testid="first-run-flow"]').getAttribute('data-partner-brand')).toBe('brokerage');
  expect(container.querySelector('[data-testid="first-run-flow"] img').getAttribute('src')).toBe(partnerOrg.logo_url);
  expect(container.querySelector('[data-testid="first-run-flow"] img').className).toContain('w-[110px]');
  expect(container.textContent).toContain('Powered by UpSprint.io');
  expect(container.querySelector('[data-testid="first-run-task-input"]')).not.toBeNull();
  await act(async () => { root.unmount(); });
});

const reachChoices = async (peek = {}) => {
  const rendered = await renderFlow({ status: 'active' }, peek, 'Prepare the brief');
  await act(async () => {});
  expect(rendered.container.querySelector('[data-testid="first-run-start-btn"]')).not.toBeNull();
  expect(rendered.container.textContent).toContain('How would you like to work?');
  expect(rendered.container.textContent).toContain('Change length · 75 min');
  expect(rendered.container.textContent).toContain('Prepare the brief');
  return rendered;
};

test('the three work choices are visible and selecting one does not start a Sprint', async () => {
  const { container, root, onLaunch, onJoinRoom, onCreateInviteRoom } = await reachChoices();
  expect(container.querySelector('[data-testid="first-run-choice-alone"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="first-run-choice-community"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="first-run-choice-invite"]')).not.toBeNull();
  await act(async () => { container.querySelector('[data-testid="first-run-choice-invite"]').click(); });
  expect(onLaunch).not.toHaveBeenCalled();
  expect(onJoinRoom).not.toHaveBeenCalled();
  expect(onCreateInviteRoom).not.toHaveBeenCalled();
  expect(container.querySelector('[data-testid="first-run-start-btn"]')).not.toBeNull();
  await act(async () => { root.unmount(); });
});

test('On my own writes the existing autostart intent and launches', async () => {
  const { container, root, onLaunch } = await reachChoices();
  await act(async () => { container.querySelector('[data-testid="first-run-choice-alone"]').click(); });
  expect(onLaunch).not.toHaveBeenCalled();
  await act(async () => { container.querySelector('[data-testid="first-run-start-btn"]').click(); });
  expect(onLaunch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint'))).toMatchObject({ title: 'Prepare the brief', duration: 75 });
  await act(async () => { root.unmount(); });
});

test('With people I invite creates a real shareable Sprint room', async () => {
  const { container, root, onLaunch, onCreateInviteRoom } = await reachChoices();
  await act(async () => { container.querySelector('[data-testid="first-run-choice-invite"]').click(); });
  expect(onCreateInviteRoom).not.toHaveBeenCalled();
  await act(async () => { container.querySelector('[data-testid="first-run-start-btn"]').click(); });
  expect(onCreateInviteRoom).toHaveBeenCalledWith({ title: 'Prepare the brief', duration: 75 });
  expect(onLaunch).not.toHaveBeenCalled();
  await act(async () => { root.unmount(); });
});

test('With the community joins the offered live room', async () => {
  const { container, root, onJoinRoom } = await reachChoices({
    total_live: 1,
    rooms: [{ key: 'room-quiet', occupancy: 1 }],
  });
  await act(async () => { container.querySelector('[data-testid="first-run-choice-community"]').click(); });
  expect(onJoinRoom).not.toHaveBeenCalled();
  await act(async () => { container.querySelector('[data-testid="first-run-start-btn"]').click(); });
  expect(onJoinRoom).toHaveBeenCalledWith('room-quiet');
  await act(async () => { root.unmount(); });
});

test('With the community opens Sprint Rooms when no room is live', async () => {
  const { container, root, onJoinRoom } = await reachChoices();
  expect(container.querySelector('[data-testid="first-run-choice-community"]').textContent).toContain('Work alongside others. Choose a Room when you start.');
  await act(async () => { container.querySelector('[data-testid="first-run-choice-community"]').click(); });
  expect(onJoinRoom).not.toHaveBeenCalled();
  await act(async () => { container.querySelector('[data-testid="first-run-start-btn"]').click(); });
  expect(onJoinRoom).toHaveBeenCalledWith(null);
  await act(async () => { root.unmount(); });
});