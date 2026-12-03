import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WhatsNextPanel from './WhatsNextPanel';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('an existing Room offers return, not another create or join action', async () => {
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  const onReturnToRoom = jest.fn();
  await act(async () => root.render(<WhatsNextPanel activeRoom onReturnToRoom={onReturnToRoom} />));
  expect(node.querySelector('[data-testid="today-join-room"]')).toBeNull();
  expect(node.querySelector('[data-testid="today-create-room"]')).toBeNull();
  await act(async () => node.querySelector('[data-testid="today-return-to-room"]').click());
  expect(onReturnToRoom).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<WhatsNextPanel activeTask={{ id: 'running' }} />));
  expect(node.textContent).toBe('');
  await act(async () => root.unmount());
  node.remove();
});
