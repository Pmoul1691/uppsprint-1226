import React, { act } from "react";
import { createRoot } from "react-dom/client";

let mockHandle = "maya-k3f9";
jest.mock("react-router-dom", () => ({
  useParams: () => ({ handle: mockHandle }),
  Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
}), { virtual: true });
import PublicWorkLogPage from "./PublicWorkLogPage";

const response = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

const days = Array.from({ length: 30 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 9, 14 + i)).toISOString().slice(0, 10),
  sprints: i % 3 === 0 ? 1 : 0,
}));

const payload = (overrides = {}) => ({
  handle: "maya-k3f9",
  first_name: "Maya",
  avatar_url: null,
  streak_days: 4,
  sprints_this_week: 3,
  sprints_last_30_days: 11,
  focus_hours_last_30_days: 12.5,
  days,
  finished_last_30_days: 7,
  finish_lines_visible: false,
  finish_lines: [],
  ...overrides,
});

let container;
let root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockHandle = "maya-k3f9";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete global.fetch;
});

test("renders a public log without credentials and with a signup CTA", async () => {
  global.fetch = jest.fn(() => response(payload()));
  await act(async () => root.render(<PublicWorkLogPage />));
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toMatch(/\/api\/public\/log\/maya-k3f9$/);
  expect(options.credentials).toBe("omit");
  expect(container.textContent).toContain("Maya is working in public on UpSprint");
  expect(container.querySelector('[data-testid="public-log-streak"]').textContent).toBe("4 days streak");
  expect(container.querySelector('[data-testid="public-log-hours"]').textContent).toBe("12.5h");
  expect(container.querySelectorAll('[data-testid="public-log-grid"] [role="listitem"]')).toHaveLength(30);
  const cta = container.querySelector('[data-testid="public-log-cta"]');
  expect(cta.textContent).toBe("Sprint with Maya on UpSprint");
  expect(cta.getAttribute("href")).toBe("/auth?mode=signup");
  expect(container.textContent).toContain("7 finish lines reached in the last 30 days.");
  expect(container.textContent).toContain("keeps the details private");
  expect(document.title).toContain("Maya is working in public");
  expect(document.querySelector('meta[name="description"]').getAttribute("content")).toContain("Maya");
});

test("lists finish lines when the member published them", async () => {
  global.fetch = jest.fn(() => response(payload({
    finish_lines_visible: true,
    finish_lines: [{ text: "Ship the pricing page", date: "2026-11-12" }],
  })));
  await act(async () => root.render(<PublicWorkLogPage />));
  const list = container.querySelector('[data-testid="public-log-finish-lines"]');
  expect(list.textContent).toContain("Ship the pricing page");
  expect(list.textContent).not.toContain("keeps the details private");
});

test("shows a not-found state for a disabled or unknown log", async () => {
  mockHandle = "nobody";
  global.fetch = jest.fn(() => response({ detail: "This work log is not public." }, 404));
  await act(async () => root.render(<PublicWorkLogPage />));
  expect(container.querySelector('[data-testid="public-log-not-found"]')).not.toBeNull();
  expect(container.textContent).toContain("This work log isn't public");
});
