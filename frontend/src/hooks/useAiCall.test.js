/**
 * StrictMode regression test for useAiCall.
 *
 * StrictMode runs mount effect setup → cleanup → setup on the initial render.
 * A guard ref flipped to false in cleanup and never re-armed in setup made
 * every request resolve without updating state (Coach tab stuck loading).
 * These tests render under <StrictMode>, the same runtime as src/index.js,
 * and assert both the success and failure paths land in state.
 */
import React, { StrictMode, act } from 'react';
import { createRoot } from 'react-dom/client';
import { useAiCall } from './useAiCall';

let latest = null;
function Harness() {
  latest = useAiCall();
  return null;
}

const mount = async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <StrictMode>
        <Harness />
      </StrictMode>
    );
  });
  return { root, container };
};

afterEach(() => {
  latest = null;
  document.body.innerHTML = '';
});

test('successful call resolves into data/lastGood and clears loading (StrictMode)', async () => {
  const { root } = await mount();
  await act(async () => {
    await latest.run(async () => ({ answer: 'do the hard thing' }));
  });
  expect(latest.loading).toBe(false);
  expect(latest.error).toBeNull();
  expect(latest.data).toEqual({ answer: 'do the hard thing' });
  expect(latest.lastGood).toEqual({ answer: 'do the hard thing' });
  await act(async () => root.unmount());
});

test('failed call sets error, keeps lastGood, and retry recovers (StrictMode)', async () => {
  const { root } = await mount();
  await act(async () => {
    await latest.run(async () => 'good-v1');
  });
  await act(async () => {
    await latest.run(async () => { throw new Error('AI unavailable'); });
  });
  expect(latest.loading).toBe(false);
  expect(latest.error).toBe('AI unavailable');
  expect(latest.lastGood).toBe('good-v1'); // last known good survives failure

  // retry re-runs the LAST fn, here the failing one, then a fresh run recovers
  await act(async () => {
    await latest.run(async () => 'good-v2');
  });
  expect(latest.error).toBeNull();
  expect(latest.data).toBe('good-v2');
  await act(async () => root.unmount());
});
