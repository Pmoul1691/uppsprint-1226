import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroupWeekSummary from './GroupWeekSummary';

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); });
const render = async props => { await act(async () => root.render(<GroupWeekSummary {...props} />)); };
const text = id => container.querySelector(`[data-testid="${id}"]`).textContent;

test('counts only shared entries and members who shared, not the whole roster', async () => {
  await render({ isCurrent: true, members: [
    { commitments: [{ completed: true }, { completed: false }] },
    { commitments: [{ completed: true }] },
    { commitments: [] },
    {},
  ] });
  expect(container.textContent).toContain('This week');
  expect(text('group-total-shared')).toBe('3');
  expect(text('group-total-complete')).toBe('2 of 3');
  expect(text('group-total-participating')).toBe('2');
  expect(container.textContent).toContain('Only Commitments shared in this space are counted.');
});

test('an empty space shows honest zeros without percentages or rankings', async () => {
  await render({});
  expect(text('group-total-shared')).toBe('0');
  expect(text('group-total-complete')).toBe('0 of 0');
  expect(text('group-total-participating')).toBe('0');
  expect(container.textContent).not.toContain('%');
});

test('refreshed data and a different selected week replace the counts', async () => {
  await render({ isCurrent: true, members: [{ commitments: [{ completed: false }] }] });
  expect(text('group-total-complete')).toBe('0 of 1');
  await render({ isCurrent: true, members: [{ commitments: [{ completed: true }] }] });
  expect(text('group-total-complete')).toBe('1 of 1');
  await render({ isCurrent: false, members: [] });
  expect(container.textContent).toContain('Selected week');
  expect(text('group-total-shared')).toBe('0');
  expect(text('group-total-complete')).toBe('0 of 0');
});
