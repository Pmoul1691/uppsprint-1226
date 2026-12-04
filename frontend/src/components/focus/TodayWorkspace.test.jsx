jest.mock('@/components/today/PersonalProgress', () => () => <div data-testid="personal-progress">Your progress</div>);
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import TodayWorkspace, { parseRepeatSuffix } from './TodayWorkspace';

jest.mock('@/context/TimerContext', () => ({
  useTimerTick: () => ({ timeRemaining: 75 * 60 }),
}));

const response = (payload, ok = true) => ({ ok, json: async () => payload });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const renderWorkspace = async (props = {}, fetchMock = jest.fn(async () => response({ count: 2 }))) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('ultradia-token', 'test-token');
  const originalFetch = global.fetch;
  global.fetch = fetchMock;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const { element, ...workspaceProps } = props;
  await act(async () => {
    root.render(element || <TodayWorkspace user={{ user_id: 'member-1' }} commitments={[]} onStartSprint={jest.fn()} {...workspaceProps} />);
    await settle();
  });
  return {
    host,
    fetchMock,
    restore: () => {
      act(() => root.unmount());
      host.remove();
      global.fetch = originalFetch;
      localStorage.clear();
    },
  };
};

test('timer and Commitments stay first before all secondary content without losing selection on resize', async () => {
  const { host, restore } = await renderWorkspace({
    oneScreen: true,
    commitments: [{ id: 'a', title: 'Keep the selected Commitment' }],
    progressRow: <button data-testid="test-progress-row">Progress</button>,
    progressPanel: <div data-testid="test-progress-panel">Results</div>,
    roomsNow: <button data-testid="test-rooms-now">Rooms now</button>,
  });
  try {
    const timer = host.querySelector('[data-testid="today-timer-panel"]');
    const list = host.querySelector('[data-testid="today-commitments-panel"]');
    const workspace = host.querySelector('[data-testid="today-workspace"]');
    expect(workspace.className).toContain('lg:grid-cols-[minmax(0,43fr)_minmax(0,57fr)]');
    expect(timer.contains(host.querySelector('[data-testid="test-progress-row"]'))).toBe(false);
    const secondary = host.querySelector('[data-testid="today-secondary-content"]');
    expect(Array.from(workspace.children)).toEqual([host.querySelector('[data-testid="personal-progress"]').parentElement, timer.parentElement, list, secondary]);
    for (const id of ['test-progress-row', 'test-progress-panel', 'test-rooms-now', 'google-tasks-card']) {
      expect(secondary.contains(host.querySelector(`[data-testid="${id}"]`))).toBe(true);
    }
    await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
    await act(async () => window.dispatchEvent(new Event('resize')));
    expect(timer.contains(host.querySelector('[data-testid="test-progress-row"]'))).toBe(false);
    expect(host.querySelector('[data-testid="today-timer-panel"]')).toBe(timer);
    expect(host.querySelector('[data-testid="today-commitments-panel"]')).toBe(list);
    expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('Keep the selected Commitment');
  } finally { restore(); }
});

test.each([
  [{ isSavingSprint: true }, 'Saving Sprint…', true],
  [{ isSavingSprint: true, sprintSaveConfirmed: true }, 'Saving Commitment…', true],
  [{ sprintSaveError: 'Retry this save' }, 'Retry saving', false],
  [{ sprintSaveError: 'Sprint is saved', sprintSaveConfirmed: true }, 'Retry Commitment done', false],
])('Today protects the frozen Sprint while a completion is pending: %p', async (state, label, disabled) => {
  const { host, restore } = await renderWorkspace({
    oneScreen: true, activeTask: { id: 'active', title: 'Call a client' },
    commitments: [{ id: 'active', title: 'Call a client', completed: false },
      { id: 'next', title: 'Write the recap', completed: false }],
    timerPhase: 'execution', isTimerRunning: false, ...state,
  });
  try {
    const finish = host.querySelector('[data-testid="today-finish-sprint"]');
    expect(finish.textContent).toBe(label);
    expect(finish.disabled).toBe(disabled);
    expect(host.querySelector('[data-testid="today-pause-resume"]').disabled).toBe(true);
    expect(host.querySelector('select[aria-label="Switch Commitment"]').disabled).toBe(true);
    const actions = [...host.querySelectorAll('button')];
    expect(actions.find(button => button.textContent === 'Commitment done').disabled).toBe(true);
    expect(actions.find(button => button.textContent === 'Discard Sprint').disabled).toBe(true);
    expect(host.querySelector('[data-testid="today-sprint-saved"]')).toBeNull();
  } finally { restore(); }
});

test('repeat phrase suffixes become the existing recurrence values', () => {
  expect(parseRepeatSuffix('Call five clients every weekday')).toMatchObject({ title: 'Call five clients', recurrence: 'weekdays' });
  expect(parseRepeatSuffix('Review the pipeline every Monday')).toMatchObject({ title: 'Review the pipeline', recurrence: 'weekly' });
  expect(parseRepeatSuffix('Send recap monthly')).toMatchObject({ title: 'Send recap', recurrence: 'monthly' });
});

test('Today shows an idle timer and persists a plan by tapping its bars', async () => {
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (options.method === 'PUT') return response({ count: 3 });
    return response({ count: 2, chosen: true, sessions: [], completed_count: 0 });
  });
  const { host, restore } = await renderWorkspace({}, fetchMock);
  try {
    expect(host.querySelector('[data-testid="today-timer-status"]').textContent).toBe('Ready');
    expect(host.querySelector('[data-testid="today-timer-countdown"]').textContent).toContain('75:00');
    await act(async () => host.querySelector('[data-testid="today-plan-sprint-3"]').click());
    await settle();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/sprint-days/plan'), expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ count: 3 }),
    }));
  } finally { restore(); }
});

describe('Google-default Today creation', () => {
  const connected = { connected: true, enabled: false, listNames: ['My Tasks'] };
  const enterText = async (host, title) => {
    const input = host.querySelector('[data-testid="today-quick-add-input"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, title);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="today-quick-add-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  };
  test.each([true, false])('connected defaults to Google even when auto-sync enabled=%s', async (enabled) => {
    const add = jest.fn(async () => ({ id: 'g1' }));
    const { host, restore } = await renderWorkspace({ googleSync: { ...connected, enabled }, onAddCommitment: add });
    try {
      expect(host.querySelector('[data-testid="today-save-destination"]').value).toBe('google');
      expect(host.textContent).toContain('My Tasks');
      await enterText(host, 'Call a buyer');
      expect(add).toHaveBeenCalledWith('Call a buyer', 'none', expect.any(String), 'google');
    } finally { restore(); }
  });
  test('disconnected saves here with an inline note', async () => {
    const add = jest.fn(async () => ({ id: 'a1' }));
    const { host, restore } = await renderWorkspace({ googleSync: { connected: false }, onAddCommitment: add });
    try {
      await enterText(host, 'Call a buyer');
      expect(add).toHaveBeenCalledWith('Call a buyer', 'none', expect.any(String), 'upsprint');
      expect(host.querySelector('[data-testid="today-save-notice"]').textContent).toBe('Saved here; Google Tasks unavailable');
    } finally { restore(); }
  });
  test('one-task workspace override resets to Google after saving', async () => {
    const add = jest.fn(async () => ({ id: 'a1' }));
    const { host, restore } = await renderWorkspace({ googleSync: connected, onAddCommitment: add });
    try {
      const choice = host.querySelector('[data-testid="today-save-destination"]');
      await act(async () => { choice.value = 'upsprint'; choice.dispatchEvent(new Event('change', { bubbles: true })); });
      await enterText(host, 'Local only');
      expect(add).toHaveBeenLastCalledWith('Local only', 'none', expect.any(String), 'upsprint');
      expect(choice.value).toBe('google');
      expect(host.querySelector('[data-testid="today-save-notice"]')).toBeNull();
      await enterText(host, 'Google next');
      expect(add).toHaveBeenLastCalledWith('Google next', 'none', expect.any(String), 'google');
    } finally { restore(); }
  });
  test('Google fallback is a successful save with the inline note', async () => {
    const add = jest.fn(async () => ({ id: 'a1', googleSaveNotice: 'Saved here; Google Tasks unavailable' }));
    const { host, restore } = await renderWorkspace({ googleSync: connected, onAddCommitment: add });
    try {
      await enterText(host, 'Keep this action');
      expect(host.querySelector('[data-testid="today-quick-add-input"]').value).toBe('');
      expect(host.querySelector('[data-testid="today-save-notice"]').textContent).toBe('Saved here; Google Tasks unavailable');
    } finally { restore(); }
  });
  test('a failed app request preserves unsaved text for retry', async () => {
    const { host, restore } = await renderWorkspace({ onAddCommitment: async () => { throw new Error('Offline'); } });
    try {
      await enterText(host, 'Do not lose this');
      expect(host.querySelector('[data-testid="today-quick-add-input"]').value).toBe('Do not lose this');
      expect(host.textContent).toContain('Offline');
    } finally { restore(); }
  });
  test('empty-list What’s next uses Google and selects the saved row', async () => {
    const add = jest.fn(async title => ({ id: 'g1', title, google_task_id: 'remote-1' }));
    const Wrapper = () => {
      const [commitments, setCommitments] = useState([]);
      return <TodayWorkspace oneScreen user={{ user_id: 'u' }} googleSync={connected} commitments={commitments}
        onAddCommitment={async (...args) => { const row = await add(...args); setCommitments([row]); return row; }} />;
    };
    const { host, restore } = await renderWorkspace({ element: <Wrapper /> });
    try {
      await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
      const input = host.querySelector('[data-testid="today-whats-next-input"]');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'First Google action');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => host.querySelector('[data-testid="today-whats-next-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      expect(add).toHaveBeenCalledWith('First Google action', 'none', expect.any(String), 'google');
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('First Google action');
      expect(host.querySelector('[data-testid="today-open-commitments"]').textContent).toContain('Google Tasks');
    } finally { restore(); }
  });
});

test('quick add passes a recurrence suffix and selects the first created Commitment', async () => {
  const onAddCommitment = jest.fn();
  const Wrapper = () => {
    const [commitments, setCommitments] = useState([]);
    return <TodayWorkspace
      user={{ user_id: 'member-1' }}
      commitments={commitments}
      onCommitmentsChange={setCommitments}
      onStartSprint={jest.fn()}
      onAddCommitment={async (title, recurrence, scheduledDate, destination) => {
        const created = { id: 'commit-1', title, recurrence, scheduled_date: scheduledDate, destination };
        onAddCommitment(title, recurrence, scheduledDate, destination);
        setCommitments((current) => [...current, created]);
        return created;
      }}
    />;
  };
  const { host, restore } = await renderWorkspace({ element: <Wrapper /> });
  try {
    const input = host.querySelector('[data-testid="today-quick-add-input"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(input, 'Call five clients every weekday');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="today-quick-add-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await settle();
    expect(onAddCommitment).toHaveBeenCalledWith('Call five clients', 'weekdays', expect.any(String), 'upsprint');
    expect(input.value).toBe('');
    expect(host.querySelector('[data-testid="today-working-on"]').textContent).toContain('Call five clients');
  } finally { restore(); }
});

test('picking a repeat option adds the typed task in one step', async () => {
  const onAddCommitment = jest.fn(async (title) => ({ id: 'commit-2', title }));
  const { host, restore } = await renderWorkspace({ onAddCommitment });
  try {
    const input = host.querySelector('[data-testid="today-quick-add-input"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(input, 'Review listings');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="today-repeat-choice"]').click());
    const daily = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Every day');
    await act(async () => { daily.click(); await settle(); });
    expect(onAddCommitment).toHaveBeenCalledTimes(1);
    expect(onAddCommitment).toHaveBeenCalledWith('Review listings', 'daily', expect.any(String), 'upsprint');
    expect(input.value).toBe('');
    expect(host.querySelector('[data-testid="today-repeat-choice"]').textContent).toContain('Once');
  } finally { restore(); }
});

test('focusing a Commitment selects it without starting a Sprint', async () => {
  const onStartSprint = jest.fn();
  const commitment = { id: 'commit-1', title: 'Call five clients', completed: false };
  const { host, restore } = await renderWorkspace({ commitments: [commitment], onStartSprint });
  try {
    const focusButton = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Focus on this');
    await act(async () => focusButton.click());
    expect(host.querySelector('[data-testid="today-working-on"]').textContent).toContain('Call five clients');
    expect(onStartSprint).not.toHaveBeenCalled();
  } finally { restore(); }
});

test('unlimited Pro allowance never shows the free-plan limit on quick add', async () => {
  const { host, restore } = await renderWorkspace({
    allowance: { is_pro: true, limit: null, used: 9, remaining: null },
  });
  try {
    expect(host.querySelector('[data-testid="today-allowance-message"]')).toBeNull();
  } finally { restore(); }
});

test('an exhausted free allowance shows the inline limit message', async () => {
  const { host, restore } = await renderWorkspace({
    allowance: { is_pro: false, limit: 3, used: 3, remaining: 0 },
  });
  try {
    expect(host.querySelector('[data-testid="today-allowance-message"]').textContent).toContain('Commitment limit');
  } finally { restore(); }
});

test('Start stays available when an earlier Sprint was left without a result', async () => {
  const onStartSprint = jest.fn(async () => {});
  const commitment = { id: 'commit-1', title: 'Call five clients', completed: false };
  const { host, restore } = await renderWorkspace({
    commitments: [commitment], onStartSprint,
    dailySession: { id: 'old', ordinal: 1, intention: 'Earlier', result: null },
  });
  try {
    const focusButton = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Focus on this');
    await act(async () => focusButton.click());
    const start = host.querySelector('[data-testid="today-start-sprint"]');
    expect(start.disabled).toBe(false);
    await act(async () => { start.click(); await settle(); });
    expect(onStartSprint).toHaveBeenCalledWith(commitment);
  } finally { restore(); }
});

test('finishing the selected Commitment moves the next one up, and a running Sprint carries on with it', async () => {
  const onSwitchCommitment = jest.fn();
  let finish;
  const Wrapper = ({ running }) => {
    const [commitments, setCommitments] = useState([
      { id: 'a', title: 'Call five clients', completed: false, due: 'Today' },
      { id: 'b', title: 'Write the listing', completed: false, due: 'Today' },
    ]);
    finish = (id) => setCommitments((current) => current.map((item) => item.id === id ? { ...item, completed: true } : item));
    return <TodayWorkspace user={{ user_id: 'member-1' }} commitments={commitments}
      activeTask={running ? { id: 'a', title: 'Call five clients' } : null}
      onSwitchCommitment={onSwitchCommitment} onStartSprint={jest.fn()} />;
  };
  const idle = await renderWorkspace({ element: <Wrapper running={false} /> });
  try {
    const focusButton = [...idle.host.querySelectorAll('button')].find((button) => button.textContent === 'Focus on this');
    await act(async () => focusButton.click());
    expect(idle.host.querySelector('[data-testid="today-working-on"]').textContent).toContain('Call five clients');
    await act(async () => { finish('a'); await settle(); });
    expect(idle.host.querySelector('[data-testid="today-working-on"]').textContent).toContain('Write the listing');
    expect(onSwitchCommitment).not.toHaveBeenCalled();
  } finally { idle.restore(); }
  const running = await renderWorkspace({ element: <Wrapper running /> });
  try {
    await act(async () => { finish('a'); await settle(); });
    expect(onSwitchCommitment).toHaveBeenCalledTimes(1);
    expect(onSwitchCommitment).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
  } finally { running.restore(); }
});

test('Google Tasks sync shows its result inline and offers Reconnect Google when sign-in expired', async () => {
  const onSyncGoogleTasks = jest.fn();
  const onReconnectGoogle = jest.fn();
  const ok = await renderWorkspace({
    onSyncGoogleTasks,
    googleSync: { enabled: true, listNames: ['My Tasks'], notice: { tone: 'ok', text: 'Synced. 3 tasks updated.' } },
  });
  try {
    await act(async () => ok.host.querySelector('[data-testid="google-tasks-sync-now"]').click());
    expect(onSyncGoogleTasks).toHaveBeenCalledTimes(1);
    expect(ok.host.querySelector('[data-testid="google-tasks-sync-notice"]').textContent).toBe('Synced. 3 tasks updated.');
  } finally { ok.restore(); }
  const expired = await renderWorkspace({
    onSyncGoogleTasks, onReconnectGoogle,
    googleSync: { enabled: true, needsReconnect: true, notice: { tone: 'error', text: 'Your Google sign-in expired.', reconnect: true } },
  });
  try {
    expect(expired.host.querySelector('[data-testid="google-tasks-sync-now"]')).toBeNull();
    expect(expired.host.querySelector('[data-testid="google-tasks-sync-notice"]').textContent).toContain('Reconnect Google');
    await act(async () => expired.host.querySelector('[data-testid="google-tasks-reconnect"]').click());
    expect(onReconnectGoogle).toHaveBeenCalledTimes(1);
  } finally { expired.restore(); }
});

describe('one-screen Today (flag on)', () => {
  const list = [
    { id: 'a', title: 'Call five clients', completed: false },
    { id: 'b', title: 'Write the listing copy', completed: false },
  ];

  test('flag off keeps the existing card', async () => {
    const { host, restore } = await renderWorkspace({ commitments: list });
    try {
      expect(host.querySelector('[data-testid="today-join-room"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="today-length-30"]')).toBeNull();
      expect(host.querySelector('[data-testid="today-whats-next"]')).toBeNull();
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('Ready when you are');
    } finally { restore(); }
  });

  test('length chips update the dial, remember the choice and reach Start', async () => {
    const onStartSprint = jest.fn();
    const { host, restore } = await renderWorkspace({ oneScreen: true, commitments: list, onStartSprint, roomsNow: <div data-testid="rooms-now-stub" /> });
    try {
      expect(host.querySelector('[data-testid="today-join-room"]').textContent).toBe('Join/ Start a room');
      expect(host.querySelector('[data-testid="rooms-now-stub"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="today-length-75"]').getAttribute('aria-pressed')).toBe('true');
      await act(async () => host.querySelector('[data-testid="today-length-45"]').click());
      expect(host.querySelector('[data-testid="today-timer-countdown"]').textContent).toContain('45:00');
      expect(localStorage.getItem('upsprint-sprint-length:member-1')).toBe('45');
      expect(host.querySelector('[data-testid="today-start-sprint"]').textContent).toContain('45-minute');
      await act(async () => { host.querySelector('[data-testid="today-start-sprint"]').click(); await settle(); });
      expect(onStartSprint).toHaveBeenCalledWith(null, { focusMinutes: 45, withOthers: false });
    } finally { restore(); }
  });

  test('the last chosen length is the default next time', async () => {
    localStorage.setItem('upsprint-sprint-length:member-1', '60');
    const { host, restore } = await renderWorkspace({ oneScreen: true });
    try {
      expect(host.querySelector('[data-testid="today-length-60"]').getAttribute('aria-pressed')).toBe('true');
      expect(host.querySelector('[data-testid="today-timer-countdown"]').textContent).toContain('60:00');
    } finally { restore(); }
  });

  test("What's next cycles the ranked Commitments and the title shows in the dial", async () => {
    const onStartSprint = jest.fn();
    const { host, restore } = await renderWorkspace({ oneScreen: true, commitments: list, onStartSprint });
    try {
      const next = () => host.querySelector('[data-testid="today-whats-next"]');
      await act(async () => next().click());
      const first = host.querySelector('[data-testid="ultradian-dial-label"]').textContent;
      expect(list.map((item) => item.title)).toContain(first);
      expect(host.querySelector('[data-testid="today-working-on"]').textContent).toContain(first);
      await act(async () => next().click());
      const second = host.querySelector('[data-testid="ultradian-dial-label"]').textContent;
      expect(second).not.toBe(first);
      await act(async () => next().click());
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe(first);
      expect(host.querySelector('[data-testid="today-whats-next-input"]')).toBeNull();
      await act(async () => next().click());
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe(second);
      await act(async () => { host.querySelector('[data-testid="today-start-sprint"]').click(); await settle(); });
      expect(onStartSprint.mock.calls[0][0].title).toBe(second);
    } finally { restore(); }
  });

  test('recovery selection changes both titles, wraps, survives Sprint end and leaves the frozen task untouched', async () => {
    const oldTask = Object.freeze({ id: 'finished', title: 'Finished client calls', startedAt: 1234 });
    const onSwitchCommitment = jest.fn();
    const onStartSprint = jest.fn();
    let endSprint;
    const Harness = () => {
      const [activeTask, setActiveTask] = useState(oldTask);
      endSprint = () => setActiveTask(null);
      return <TodayWorkspace oneScreen user={{ user_id: 'member-1' }} commitments={list}
        activeTask={activeTask} timerPhase="recovery" isTimerRunning
        onSwitchCommitment={onSwitchCommitment} onStartSprint={onStartSprint} />;
    };
    const { host, restore } = await renderWorkspace({ element: <Harness /> });
    try {
      for (const expected of [list[0].title, list[1].title, list[0].title]) {
        await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
        expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe(expected);
        expect(host.querySelector('[data-testid="today-working-on"]').textContent).toContain(expected);
        expect(host.querySelector('[data-testid="today-up-next"]').textContent).toContain(expected);
      }
      expect(onSwitchCommitment).not.toHaveBeenCalled();
      expect(oldTask).toEqual({ id: 'finished', title: 'Finished client calls', startedAt: 1234 });
      await act(async () => endSprint());
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe(list[0].title);
      await act(async () => host.querySelector('[data-testid="today-start-sprint"]').click());
      expect(onStartSprint).toHaveBeenCalledWith(list[0], expect.any(Object));
    } finally { restore(); }
  });

  test('standalone Google Tasks cycle and Start receives the existing Google timer shape', async () => {
    const onStartSprint = jest.fn();
    const { host, restore } = await renderWorkspace({
      oneScreen: true, googleTasks: [
        { id: 'g1', title: 'Google client call', listId: 'list-1', priority: 'high' },
        { id: 'g2', title: 'Google listing prep', listId: 'list-1', priority: 'low' },
        { id: 'done', title: 'Already done', status: 'completed' },
      ], onStartSprint,
    });
    try {
      for (const expected of ['Google client call', 'Google listing prep', 'Google client call']) {
        await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
        expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe(expected);
      }
      await act(async () => host.querySelector('[data-testid="today-start-sprint"]').click());
      expect(onStartSprint).toHaveBeenCalledWith(expect.objectContaining({
        id: 'gtask_g1', googleTaskId: 'g1', listId: 'list-1', isGoogleTask: true,
      }), expect.any(Object));
    } finally { restore(); }
  });

  test("an empty list turns What's next into an input that adds and loads the Commitment", async () => {
    const onAddCommitment = jest.fn(async (title) => ({ id: 'new-1', title }));
    const Wrapper = () => {
      const [commitments, setCommitments] = useState([]);
      return <TodayWorkspace oneScreen user={{ user_id: 'member-1' }} commitments={commitments} onStartSprint={jest.fn()}
        onAddCommitment={async (...args) => { const created = await onAddCommitment(...args); setCommitments([created]); return created; }} />;
    };
    const { host, restore } = await renderWorkspace({ element: <Wrapper /> });
    try {
      await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
      const input = host.querySelector('[data-testid="today-whats-next-input"]');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'Prep the open house');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { host.querySelector('[data-testid="today-whats-next-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle(); });
      expect(onAddCommitment).toHaveBeenCalledWith('Prep the open house', 'none', expect.any(String), 'upsprint');
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('Prep the open house');
      expect(host.querySelector('[data-testid="today-whats-next"]')).not.toBeNull();
    } finally { restore(); }
  });

  test('quick add loads the new Commitment even when another one was selected', async () => {
    const Wrapper = () => {
      const [commitments, setCommitments] = useState(list);
      return <TodayWorkspace oneScreen user={{ user_id: 'member-1' }} commitments={commitments} onStartSprint={jest.fn()}
        onAddCommitment={async (title) => { const created = { id: 'q1', title }; setCommitments((c) => [...c, created]); return created; }} />;
    };
    const { host, restore } = await renderWorkspace({ element: <Wrapper /> });
    try {
      await act(async () => host.querySelector('[data-testid="today-whats-next"]').click());
      const input = host.querySelector('[data-testid="today-quick-add-input"]');
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(input, 'Text the Hendersons');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { host.querySelector('[data-testid="today-quick-add-form"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle(); });
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('Text the Hendersons');
    } finally { restore(); }
  });

  test('Join/ Start a room opens the Room independently without starting a Sprint', async () => {
    const onStartSprint = jest.fn();
    const onJoinRoom = jest.fn();
    const { host, restore } = await renderWorkspace({ oneScreen: true, onJoinRoom, onStartSprint });
    try {
      const button = host.querySelector('[data-testid="today-join-room"]');
      expect(button.tagName).toBe('BUTTON');
      expect(button.textContent).toBe('Join/ Start a room');
      expect(button.className).toContain('min-h-12');
      expect(host.querySelector('[data-testid="today-with-others-toggle"]')).toBeNull();
      await act(async () => button.click());
      expect(onJoinRoom).toHaveBeenCalledTimes(1);
      expect(onStartSprint).not.toHaveBeenCalled();
      await act(async () => { host.querySelector('[data-testid="today-start-sprint"]').click(); await settle(); });
      expect(onStartSprint).toHaveBeenCalledWith(null, { focusMinutes: 75, withOthers: false });
    } finally { restore(); }
  });

  test('Room button remains available during a Sprint and falls back to the Rooms list', async () => {
    const onOpenRooms = jest.fn();
    const { host, restore } = await renderWorkspace({
      oneScreen: true, onOpenRooms, activeTask: { id: 'active', title: 'Call a client' },
      timerPhase: 'execution', isTimerRunning: true,
    });
    try {
      await act(async () => host.querySelector('[data-testid="today-join-room"]').click());
      expect(onOpenRooms).toHaveBeenCalledTimes(1);
    } finally { restore(); }
  });

  test('a launch request from elsewhere loads into the timer', async () => {
    const { requestTodayLoad } = require('@/lib/featureFlags');
    const { host, restore } = await renderWorkspace({ oneScreen: true, commitments: list });
    try {
      await act(async () => requestTodayLoad({ id: 'b', title: 'Write the listing copy' }));
      expect(host.querySelector('[data-testid="ultradian-dial-label"]').textContent).toBe('Write the listing copy');
    } finally { restore(); }
  });
});

describe('one-screen Today button emphasis', () => {
  const list = [
    { id: 'a', title: 'Call five clients', completed: false },
    { id: 'b', title: 'Write the listing copy', completed: false },
  ];
  const filled = (el) => el.className.includes('bg-app-action');

  test('What\'s next stays coral while Start keeps its existing idle and recovery styles', async () => {
    let setProps;
    const Harness = () => {
      const [extra, set] = useState({});
      setProps = set;
      return <TodayWorkspace user={{ user_id: 'member-1' }} oneScreen commitments={list} onStartSprint={jest.fn()}
        dailySession={{ id: 'earlier', ordinal: 1, intention: 'Earlier', focus_completed_at: '2026-11-27T10:00:00Z' }} {...extra} />;
    };
    const { host, restore } = await renderWorkspace({ element: <Harness /> });
    const start = () => host.querySelector('[data-testid="today-start-sprint"]');
    const next = () => host.querySelector('[data-testid="today-whats-next"]');
    try {
      // A Sprint finished earlier today does not flip the emphasis.
      expect(filled(start())).toBe(true);
      expect(filled(next())).toBe(true);
      expect(next().style.getPropertyValue('--app-action')).toBe('#AE4F56');
      expect(next().style.getPropertyValue('--app-on-action')).toBe('#FFFFFF');
      expect(next().className).toContain('active:bg-[#78373D]');
      expect(next().className).toContain('focus-visible:outline-app-action');
      expect(start().style.getPropertyValue('--app-action')).toBe('');
      await act(async () => setProps({ activeTask: { id: 'a', title: 'Call five clients' }, timerPhase: 'recovery', isTimerRunning: true }));
      expect(filled(next())).toBe(true);
      await act(async () => setProps({ activeTask: null, timerPhase: 'execution', isTimerRunning: false }));
      expect(filled(next())).toBe(true);
      expect(filled(start())).toBe(false);
      // Picking what's next hands the lead back to Start.
      await act(async () => next().click());
      expect(filled(start())).toBe(true);
      expect(filled(next())).toBe(true);
    } finally { restore(); }
  });
});

describe('one-screen Today Sprint saved card', () => {
  const savedSprint = { id: 'evt-1', title: 'Call three past clients', minutes: 45, recoveryEndsAt: Date.now() + 15 * 60000 };
  const session = { id: 's1', intention: 'Call three past clients', focus_completed_at: '2026-11-28T15:00:00Z', result: null };

  test('replaces the How did that go step and starts the next Sprint at the same length', async () => {
    const onStartSprint = jest.fn(async () => ({}));
    const onRecordDailyResult = jest.fn();
    localStorage.setItem('upsprint-sprint-length', '45');
    const { host, restore } = await renderWorkspace({
      oneScreen: true, savedSprint, dailySession: session, onStartSprint, onRecordDailyResult,
    });
    try {
      expect(host.querySelector('[data-testid="today-sprint-saved"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="daily-sprint-result"]')).toBeNull();
      expect(host.querySelector('[data-testid="today-start-sprint"]')).toBeNull();
      expect(host.querySelector('[data-testid="today-recovery-countdown"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="today-whats-next"]')).not.toBeNull();
      await act(async () => host.querySelector('[data-testid="today-sprint-saved-not-done"]').click());
      expect(onRecordDailyResult).toHaveBeenCalledWith('not_done');
      const startNext = host.querySelector('[data-testid="today-start-next"]');
      await act(async () => startNext.click());
      expect(onStartSprint).toHaveBeenCalledWith(null, expect.objectContaining({ focusMinutes: Number(startNext.textContent.match(/(\d+)-minute/)[1]) }));
    } finally { restore(); }
  });

  test('with the flag off the saved card never shows', async () => {
    const { host, restore } = await renderWorkspace({ oneScreen: false, savedSprint, dailySession: session });
    try {
      expect(host.querySelector('[data-testid="today-sprint-saved"]')).toBeNull();
      expect(host.querySelector('[data-testid="daily-sprint-result"]')).not.toBeNull();
    } finally { restore(); }
  });
});

test('one-screen Today replaces a raw network failure with plain words and Try again', async () => {
  const onStartSprint = jest.fn()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValueOnce(undefined);
  const { host, restore } = await renderWorkspace({ oneScreen: true, onStartSprint });
  try {
    await act(async () => host.querySelector('[data-testid="today-start-sprint"]').click());
    await settle();
    const alert = host.querySelector('[data-testid="today-start-offline"]');
    expect(alert.textContent).toContain("Couldn't start the Sprint. Check your connection and try again.");
    expect(host.textContent).not.toContain('Failed to fetch');
    await act(async () => host.querySelector('[data-testid="today-start-retry"]').click());
    await settle();
    expect(onStartSprint).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-testid="today-start-offline"]')).toBeNull();
  } finally { restore(); }
});

test('a parent "Failed to fetch" message is never shown raw on one-screen Today', async () => {
  const { host, restore } = await renderWorkspace({ oneScreen: true, dailyFlowError: 'Failed to fetch' });
  try {
    expect(host.querySelector('[data-testid="today-start-offline"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="daily-sprint-error"]')).toBeNull();
  } finally { restore(); }
});

test('flag off keeps the original error line', async () => {
  const { host, restore } = await renderWorkspace({ dailyFlowError: 'Failed to fetch' });
  try {
    expect(host.querySelector('[data-testid="today-start-offline"]')).toBeNull();
    expect(host.querySelector('[data-testid="daily-sprint-error"]').textContent).toBe('Failed to fetch');
  } finally { restore(); }
});
