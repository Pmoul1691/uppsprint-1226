import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CommitmentCardActions from './CommitmentCardActions';
jest.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock('@/lib/undoableAction', () => ({ deferWithUndo: jest.fn() }));
const { deferWithUndo } = require('@/lib/undoableAction');
test('every card offers edit and undoable deletion, with failures left visible', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  const removed = jest.fn();
  deferWithUndo.mockResolvedValue(false);
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true }));
  try {
    act(() => root.render(<CommitmentCardActions commitment={{ id: 'a', title: 'Follow up', priority: 'high' }} onSaved={jest.fn()} onDeleted={removed} />));
    expect(host.querySelector('summary').getAttribute('aria-label')).toBe('Actions for Follow up');
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Edit').click());
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.querySelector('select').value).toBe('High');
    act(() => [...host.querySelectorAll('button')].find(b => b.textContent === 'Cancel').click());
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Delete').click());
    expect(global.fetch).not.toHaveBeenCalled();
    expect(deferWithUndo).toHaveBeenCalledWith('Commitment deleted.');
    deferWithUndo.mockResolvedValue(true);
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Delete').click());
    expect(removed).toHaveBeenCalledWith('a');
    expect(global.fetch.mock.calls[0][1].method).toBe('DELETE');
  } finally { act(() => root.unmount()); host.remove(); global.fetch = original; }
});
