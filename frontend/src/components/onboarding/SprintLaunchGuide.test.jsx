import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import SprintLaunchGuide from './SprintLaunchGuide';
import SprintSetupChoices from './SprintSetupChoices';

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderGuide = async (peek = {}, props = {}) => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => peek }));
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const callbacks = {
    onCancel: jest.fn(),
    onLaunch: jest.fn(),
    onCreateInviteRoom: jest.fn(() => Promise.resolve()),
    onJoinRoom: jest.fn(),
  };
  await act(async () => {
    root.render(<SprintLaunchGuide initialTaskName="Prepare the brief" {...callbacks} {...props} />);
  });
  return { container, root, ...callbacks };
};

test.each(['alone', 'invite', 'community'])('an explicit Today %s choice overrides remembered mode without launching', async (mode) => {
  const { container, onLaunch, onCreateInviteRoom, onJoinRoom, root } = await renderGuide({}, { initialRoomChoice: mode });
  const suffix = { alone: 'alone', invite: 'invite', community: 'community' }[mode];
  expect(container.querySelector(`[data-testid="sprint-guide-${suffix}"]`).getAttribute('aria-pressed')).toBe('true');
  expect(onLaunch).not.toHaveBeenCalled();
  expect(onCreateInviteRoom).not.toHaveBeenCalled();
  expect(onJoinRoom).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  jest.restoreAllMocks();
});

const startSelected = async (rendered) => {
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-start"]').click();
  });
};

test('starts a private Sprint with the chosen Commitment and duration', async () => {
  const rendered = await renderGuide();
  expect(rendered.container.querySelector('[data-testid="sprint-guide-start"]')).not.toBeNull();
  expect(rendered.container.querySelector('[data-testid="sprint-guide-alone"]').getAttribute('aria-pressed')).toBe('true');
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-alone"]').click();
  });
  expect(rendered.onLaunch).not.toHaveBeenCalled();
  await startSelected(rendered);
  expect(rendered.onLaunch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint'))).toMatchObject({
    title: 'Prepare the brief',
    duration: 75,
  });
  expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint')).commitmentKey).toBeTruthy();
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-alone"]').click();
  });
  expect(rendered.onLaunch).toHaveBeenCalledTimes(1);
  await act(async () => { rendered.root.unmount(); });
});

test('remembers submitted preferences but never joins or creates a Room on return', async () => {
  const rendered = await renderGuide({}, { userId: 'repeat-member' });
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-duration-75"]').click();
    rendered.container.querySelector('[data-testid="sprint-guide-invite"]').click();
  });
  // A cancelled choice is not a saved preference.
  expect(localStorage.getItem('upsprint-sprint-preferences:repeat-member')).toBeNull();
  await startSelected(rendered);
  await act(async () => { rendered.root.unmount(); });
  const returning = await renderGuide({}, { userId: 'repeat-member' });
  expect(returning.container.querySelector('[data-testid="sprint-guide-duration-75"]').getAttribute('aria-pressed')).toBe('true');
  expect(returning.container.querySelector('[data-testid="sprint-guide-invite"]').getAttribute('aria-pressed')).toBe('true');
  expect(returning.onJoinRoom).not.toHaveBeenCalled();
  expect(returning.onCreateInviteRoom).not.toHaveBeenCalled();
  expect(returning.onLaunch).not.toHaveBeenCalled();
  await act(async () => { returning.root.unmount(); });
  const other = await renderGuide({}, { userId: 'other-member' });
  expect(other.container.querySelector('[data-testid="sprint-guide-alone"]').getAttribute('aria-pressed')).toBe('true');
  expect(other.container.querySelector('[data-testid="sprint-guide-duration-75"]').getAttribute('aria-pressed')).toBe('true');
  await act(async () => { other.root.unmount(); });
});

test('failed invitation does not replace a member’s previous preferences', async () => {
  localStorage.setItem('upsprint-sprint-preferences:repeat-member', JSON.stringify({ duration: 20, workMode: 'alone' }));
  const rendered = await renderGuide({}, { userId: 'repeat-member' });
  rendered.onCreateInviteRoom.mockRejectedValueOnce(new Error('Try again'));
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-duration-75"]').click();
    rendered.container.querySelector('[data-testid="sprint-guide-invite"]').click();
  });
  await startSelected(rendered);
  expect(JSON.parse(localStorage.getItem('upsprint-sprint-preferences:repeat-member'))).toEqual({ duration: 20, workMode: 'alone' });
  await act(async () => { rendered.root.unmount(); });
});

test('creates a shareable Sprint for invited people', async () => {
  const rendered = await renderGuide();
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-invite"]').click();
  });
  expect(rendered.onCreateInviteRoom).not.toHaveBeenCalled();
  await startSelected(rendered);
  expect(rendered.onCreateInviteRoom).toHaveBeenCalledWith({
    title: 'Prepare the brief',
    duration: 75,
  });
  await act(async () => { rendered.root.unmount(); });
});

test('joins the busiest live public Sprint', async () => {
  const rendered = await renderGuide({
    total_live: 3,
    rooms: [
      { key: 'quiet-room', occupancy: 1 },
      { key: 'busy-room', occupancy: 2 },
    ],
  });
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-community"]').click();
  });
  expect(rendered.onJoinRoom).not.toHaveBeenCalled();
  await startSelected(rendered);
  expect(rendered.onJoinRoom).toHaveBeenCalledWith('busy-room');
  expect(JSON.parse(localStorage.getItem('upsprint-room-commitment-intent'))).toMatchObject({
    title: 'Prepare the brief',
  });
  await act(async () => { rendered.root.unmount(); });
});

test('locks other launch choices while a shared Sprint is being created', async () => {
  let finishCreate;
  const rendered = await renderGuide();
  rendered.onCreateInviteRoom.mockImplementation(() => new Promise((resolve) => { finishCreate = resolve; }));
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-invite"]').click();
  });
  await startSelected(rendered);
  expect(rendered.container.querySelector('[data-testid="sprint-guide-start"]').getAttribute('aria-busy')).toBe('true');
  expect(rendered.container.querySelector('[data-testid="sprint-guide-alone"]').disabled).toBe(true);
  expect(rendered.container.querySelector('[data-testid="sprint-guide-community"]').disabled).toBe(true);
  await act(async () => { finishCreate(); });
  await act(async () => { rendered.root.unmount(); });
});

test('shows invite failure and retries from the same setup screen', async () => {
  const rendered = await renderGuide();
  rendered.onCreateInviteRoom
    .mockRejectedValueOnce(new Error('The room is busy.'))
    .mockResolvedValueOnce();
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-guide-invite"]').click();
  });
  await startSelected(rendered);
  expect(rendered.container.querySelector('[data-testid="sprint-guide-invite-error"]').textContent).toContain('The room is busy.');
  expect(rendered.container.querySelector('[data-testid="sprint-guide-start"]')).not.toBeNull();
  await startSelected(rendered);
  expect(rendered.onCreateInviteRoom).toHaveBeenCalledTimes(2);
  await act(async () => { rendered.root.unmount(); });
});

test('returning members see neutral setup copy and truthful ways to work', async () => {
  const rendered = await renderGuide({ total_live: 2, rooms: [{ key: 'room-a', occupancy: 2 }] });
  expect(rendered.container.textContent).toContain('Pick a Commitment');
  expect(rendered.container.textContent).not.toContain('first Commitment');
  expect(rendered.container.textContent).toContain('On my own');
  expect(rendered.container.textContent).toContain('A private Sprint, just for you.');
  expect(rendered.container.textContent).toContain('Invite others');
  expect(rendered.container.textContent).toContain('How would you like to work?');
  expect(rendered.container.textContent).toContain('Create a shared Sprint room');
  expect(rendered.container.textContent).toContain('Join a Room');
  expect(rendered.container.textContent).toContain('2 live rooms available');
  expect(rendered.container.textContent).not.toContain('people are focusing');
  await act(async () => { rendered.root.unmount(); });
});

test('first-Sprint copy appears only when explicitly requested', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const testIds = {
    input: 'first-input',
    duration: (minutes) => `first-duration-${minutes}`,
    start: 'first-start',
    alone: 'first-alone',
    aloneLabel: 'first-alone-label',
    invite: 'first-invite',
    community: 'first-community',
    inviteError: 'first-invite-error',
    joinRoom: 'first-join-room',
    back: 'first-back',
  };
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({}) }));
  await act(async () => {
    root.render(
      <SprintSetupChoices
        isFirstSprint
        onLaunch={jest.fn()}
        onCreateInviteRoom={jest.fn()}
        onJoinRoom={jest.fn()}
        testIds={testIds}
      />
    );
  });
  expect(container.textContent).toContain('Choose your first Commitment');
  expect(container.textContent).toContain('Your Commitment will follow you into your first Sprint.');
  expect(container.textContent).toContain('How would you like to work?');
  expect(container.querySelector('[data-testid="first-duration-20"]')).toBeNull();
  expect(container.querySelector('[data-testid="first-duration-45"]')).toBeNull();
  expect(container.querySelector('[data-testid="first-duration-75"]').getAttribute('aria-pressed')).toBe('true');
  await act(async () => { root.unmount(); });
});

test('selects an open Commitment by identity even when titles are duplicated', async () => {
  const rendered = await renderGuide({}, {
    initialTaskName: '',
    commitments: [
      { id: 'first', title: 'Call the lender' },
      { id: 'second', title: 'Call the lender' },
      { id: 'done', title: 'Finished action', completed: true },
    ],
  });
  const radios = rendered.container.querySelectorAll('input[type="radio"]');
  expect(radios).toHaveLength(2);
  expect(rendered.container.querySelector('[data-testid="sprint-guide-start"]').disabled).toBe(false);
  expect(radios[0].checked).toBe(true);
  await act(async () => { radios[1].click(); });
  await act(async () => { rendered.container.querySelector('[data-testid="sprint-guide-alone"]').click(); });
  await startSelected(rendered);
  expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint'))).toMatchObject({
    title: 'Call the lender', commitmentId: 'second',
  });
  await act(async () => { rendered.root.unmount(); });
});

test('editing a selected Commitment names a new action instead of reusing its identity', async () => {
  const rendered = await renderGuide({}, {
    commitments: [{ id: 'saved', title: 'Prepare the brief' }],
    initialCommitmentId: 'saved',
  });
  expect(rendered.container.querySelector('[data-testid="sprint-guide-task-input"]')).toBeNull();
  expect(rendered.container.querySelector('[data-testid="sprint-selected-commitment"]').textContent).toContain('Prepare the brief');
  await act(async () => {
    rendered.container.querySelector('[data-testid="sprint-add-new-commitment"]').click();
  });
  const input = rendered.container.querySelector('[data-testid="sprint-guide-task-input"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Follow up with buyers');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { rendered.container.querySelector('[data-testid="sprint-guide-alone"]').click(); });
  await startSelected(rendered);
  const intent = JSON.parse(localStorage.getItem('ultradia-autostart-sprint'));
  expect(intent.title).toBe('Follow up with buyers');
  expect(intent.commitmentId).toBeUndefined();
  await act(async () => { rendered.root.unmount(); });
});

test('keeps a supplied freeform Commitment visible while open choices are available', async () => {
  const rendered = await renderGuide({}, {
    initialTaskName: 'Call the surveyor',
    commitments: [{ id: 'saved', title: 'Prepare the brief' }],
  });
  const input = rendered.container.querySelector('[data-testid="sprint-guide-task-input"]');
  expect(input).not.toBeNull();
  expect(input.value).toBe('Call the surveyor');
  await act(async () => { rendered.root.unmount(); });
});
