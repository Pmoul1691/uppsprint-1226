import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CreateRoomNowButton from './CreateRoomNowButton';

global.IS_REACT_ACT_ENVIRONMENT = true;

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });

afterEach(() => {
  document.body.innerHTML = '';
  sessionStorage.clear();
  jest.restoreAllMocks();
});

test('requests the shared Sprint chooser instead of creating a room', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const onOpen = jest.fn((event) => event.preventDefault());
  window.addEventListener('ultradia:open-sprint-guide', onOpen);

  await act(async () => {
    root.render(<CreateRoomNowButton />);
  });
  await act(async () => {
    container.querySelector('[data-testid="create-room-now-btn"]').click();
  });

  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('ultradia-open-sprint-guide')).toBeNull();

  window.removeEventListener('ultradia:open-sprint-guide', onOpen);
  await act(async () => { root.unmount(); });
});

test('carries the shared chooser request into AppShell from a public page', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<CreateRoomNowButton variant="public" authed />);
  });
  await act(async () => {
    container.querySelector('[data-testid="create-room-now-btn-public"]').click();
  });

  expect(sessionStorage.getItem('ultradia-open-sprint-guide')).toBe('true');
  expect(mockNavigate).toHaveBeenCalledWith('/app');
  await act(async () => { root.unmount(); });
});