import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PromptQueueProvider, usePromptSlot } from './PromptQueueContext';
import { setDndActive } from '@/lib/dnd';

let mockTimer = { activeTask: null };
let mockRoom = { step: 'inactive', externalSession: null };
jest.mock('./TimerContext', () => ({ useTimer: () => mockTimer }));
jest.mock('@/contexts/SprintRoomContext', () => ({ useSprintRoom: () => mockRoom }));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root; let container; const slots = {};

function Prompt({ id, wanted = true }) {
  const slot = usePromptSlot(id, wanted);
  slots[id] = slot;
  return slot.active ? <p data-prompt={id}>{id}</p> : null;
}

const App = ({ enabled = true, ids = ['sms-opt-in', 'first-sprint', 'price-interest'] }) => (
  <PromptQueueProvider enabled={enabled} userId="u1">
    {ids.map((id) => <Prompt key={id} id={id} />)}
  </PromptQueueProvider>
);
const shown = () => [...container.querySelectorAll('[data-prompt]')].map((node) => node.dataset.prompt);
const render = async (ui) => { await act(async () => root.render(ui)); };

beforeEach(() => {
  localStorage.clear();
  mockTimer = { activeTask: null };
  mockRoom = { step: 'inactive', externalSession: null };
  setDndActive(false);
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); });

test('shows one prompt at a time, then the next after dismissal', async () => {
  await render(<App />);
  expect(shown()).toEqual(['first-sprint']);
  await act(async () => slots['first-sprint'].dismiss());
  expect(shown()).toEqual(['price-interest']);
  await act(async () => slots['price-interest'].dismiss());
  expect(shown()).toEqual(['sms-opt-in']);
});

test('stays silent while a Sprint runs or a Room is open', async () => {
  mockTimer = { activeTask: { id: 'a' } };
  await render(<App />);
  expect(shown()).toEqual([]);
  mockTimer = { activeTask: null };
  mockRoom = { step: 'live', externalSession: null };
  await render(<App />);
  expect(shown()).toEqual([]);
  mockRoom = { step: 'inactive', externalSession: { url: '/coworking' } };
  await render(<App />);
  expect(shown()).toEqual([]);
  mockRoom = { step: 'inactive', externalSession: null };
  await render(<App />);
  expect(shown()).toEqual(['first-sprint']);
});

test('stays silent with Do Not Disturb on', async () => {
  await render(<App />);
  await act(async () => setDndActive(true));
  expect(shown()).toEqual([]);
  await act(async () => setDndActive(false));
  expect(shown()).toEqual(['first-sprint']);
});

test('a dismissed prompt does not come back the same day', async () => {
  await render(<App ids={['sms-opt-in']} />);
  await act(async () => slots['sms-opt-in'].dismiss());
  await act(async () => root.unmount());
  root = createRoot(container);
  await render(<App ids={['sms-opt-in']} />);
  expect(shown()).toEqual([]);
});

test('with the flag off every prompt behaves as before', async () => {
  await render(<App enabled={false} />);
  expect(shown().sort()).toEqual(['first-sprint', 'price-interest', 'sms-opt-in']);
});
