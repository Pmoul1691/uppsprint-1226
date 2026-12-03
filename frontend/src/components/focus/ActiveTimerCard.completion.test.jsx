import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActiveTimerCard from './ActiveTimerCard';

jest.mock('../../context/TimerContext', () => ({
  useTimerTick: () => ({ timeRemaining: 0 }),
}));
jest.mock('../UltradianDial', () => () => null);
jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ children, initial, animate, exit, ...props }) => <div {...props}>{children}</div>,
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root, container;
beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); });
const props = {
  activeTask: { id: 'local', title: 'Write the outline' },
  timerPhase: 'recovery', isTimerRunning: false,
  commitments: [], googleTasks: [], sessionCommitments: [],
};

test('Finish Sprint remains available after recovery has reached zero', async () => {
  const finishSprint = jest.fn();
  await act(async () => root.render(<ActiveTimerCard {...props} finishSprint={finishSprint} />));
  const finish = container.querySelector('[data-testid="finish-sprint-btn"]');
  expect(finish.textContent).toBe('Finish Sprint');
  expect(finish.disabled).toBe(false);
  expect(container.querySelector('[data-testid="resume-timer"]').disabled).toBe(true);
  await act(async () => finish.click());
  expect(finishSprint).toHaveBeenCalledTimes(1);
});

test('recovery has one primary action and keeps timer explanations in Details', async () => {
  await act(async () => root.render(<ActiveTimerCard {...props} />));
  expect(container.querySelectorAll('button.bg-app-action')).toHaveLength(1);
  const options = container.querySelector('[data-testid="active-sprint-options"]');
  expect(options.open).toBe(false);
  expect(options.querySelector('[data-testid="timer-visibility-note"]')).toBeTruthy();
  expect(container.querySelector('[data-testid="skip-break-btn"]').className).not.toContain('bg-app-action');
});

test('the daily Done prompt takes priority without removing Finish Sprint', async () => {
  const finishSprint = jest.fn();
  await act(async () => root.render(<ActiveTimerCard {...props} resultPromptVisible finishSprint={finishSprint} />));
  const finish = container.querySelector('[data-testid="finish-sprint-btn"]');
  expect(finish.className).not.toContain('bg-app-action');
  expect(finish.disabled).toBe(false);
  await act(async () => finish.click());
  expect(finishSprint).toHaveBeenCalledTimes(1);
});

test('an error offers a retry without enabling discard or a second completion action', async () => {
  const retrySprintCompletion = jest.fn();
  await act(async () => root.render(<ActiveTimerCard
    {...props} sprintCompletionError="Still here. Try again."
    retrySprintCompletion={retrySprintCompletion}
  />));
  expect(container.querySelector('[role="alert"]').textContent).toContain('Try again');
  expect(container.querySelector('[data-testid="stop-task"]').disabled).toBe(true);
  await act(async () => container.querySelector('[data-testid="finish-sprint-btn"]').click());
  expect(retrySprintCompletion).toHaveBeenCalledTimes(1);
});