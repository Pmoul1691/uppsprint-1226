// Tiny DOM helpers for the one-screen Today Jest tests (the project does not
// ship Testing Library). Not imported by app code.
import { act } from 'react';
import { createRoot } from 'react-dom/client';

export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function mount(element) {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(element); await settle(); });
  const unmount = () => { act(() => root.unmount()); host.remove(); };
  return { host, unmount };
}

export const byTestId = (id, scope = document) => scope.querySelector(`[data-testid="${id}"]`);
export const byText = (text, selector = 'button', scope = document) =>
  Array.from(scope.querySelectorAll(selector)).find((node) => node.textContent.trim() === text) || null;

export async function click(node) {
  if (!node) throw new Error('click: element not found');
  await act(async () => { node.click(); await settle(); });
}

export async function flush(times = 3) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await settle(); });
  }
}

export async function waitUntil(check, { timeout = 1500 } = {}) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeout) {
    try { return check(); } catch (error) { lastError = error; }
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  }
  if (lastError) throw lastError;
  return check();
}

export async function fire(node, type, init = {}) {
  await act(async () => {
    let event;
    if (type.startsWith('touch')) {
      event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, init);
    } else if (type.startsWith('key')) {
      event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    } else {
      event = new Event(type, { bubbles: true, cancelable: true });
    }
    node.dispatchEvent(event);
    await settle();
  });
}
