import React, { act } from "react";
import { createRoot } from "react-dom/client";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ token: "invite-token" }),
}), { virtual: true });
jest.mock("./UltradiaNav", () => () => null);
jest.mock("./UltradiaFooter", () => () => null);
jest.mock("../Logo", () => ({ BrandText: ({ children }) => <span>{children}</span> }));
import AcceptInvitePage from "./AcceptInvitePage";

const response = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

let container;
let root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  mockNavigate.mockClear();
  jest.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.clearAllTimers();
  jest.useRealTimers();
  delete global.fetch;
});

test("existing member signs in normally and returns to the invitation", async () => {
  global.fetch = jest.fn()
    .mockImplementationOnce(() => response({ status: "pending", team_name: "Team" }))
    .mockImplementationOnce(() => response({ detail: "Sign in with your invited email to accept this invite" }, 401));
  await act(async () => root.render(<AcceptInvitePage />));
  expect(localStorage.getItem("ultradia-token")).toBeNull();
  act(() => container.querySelector('[data-testid="accept-invite-signin-btn"]').click());
  expect(mockNavigate).toHaveBeenCalledWith(
    `/auth?mode=login&redirect=${encodeURIComponent("/teams/accept/invite-token")}`,
  );
});

test("signed-in member uses authenticated acceptance and keeps the original session", async () => {
  localStorage.setItem("ultradia-token", "existing-session");
  global.fetch = jest.fn()
    .mockImplementationOnce(() => response({ status: "pending", team_name: "Team" }))
    .mockImplementationOnce(() => response({ team_id: "team1", user: { account_level: "team" } }));
  await act(async () => root.render(<AcceptInvitePage user={{ email: "member@example.com" }} />));
  const [url, options] = global.fetch.mock.calls[1];
  expect(url).toMatch(/\/invite\/invite-token\/accept$/);
  expect(options.headers.Authorization).toBe("Bearer existing-session");
  expect(localStorage.getItem("ultradia-token")).toBe("existing-session");
});

test("accepted invite does not call either acceptance endpoint", async () => {
  global.fetch = jest.fn(() => response({ status: "accepted", team_name: "Team" }));
  await act(async () => root.render(<AcceptInvitePage />));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("ultradia-token")).toBeNull();
  expect(container.textContent).toContain("already accepted");
});
