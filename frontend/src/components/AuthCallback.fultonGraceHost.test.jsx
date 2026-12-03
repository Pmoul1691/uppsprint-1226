import React, { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AuthCallback from "./AuthCallback";
import analytics from "@/utils/analytics";

const mockNavigate = jest.fn();
const mockOnLogin = jest.fn();
const originalFetch = global.fetch;
let mockFulton = true;
let mockSober = false;
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams(global.window.location.search)],
}));
jest.mock("@/lib/fultonGraceHost", () => ({ isFultonGraceHost: () => mockFulton }));
jest.mock("@/lib/soberFounders", () => ({
  isSoberFoundersHost: () => mockSober, SOBER_FOUNDERS_PATH: "/group-spaces/sober",
}));
jest.mock("@/utils/analytics", () => ({
  __esModule: true,
  default: { accountCreated: jest.fn(), closeConvertLead: jest.fn() },
  getReferralCode: () => "referral",
  clearReferralCode: jest.fn(),
}));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockFulton = true;
  mockSober = false;
  window.history.replaceState({}, "", "/auth/callback#code=one-use-code");
  global.fetch = jest.fn().mockImplementation(async (url) => {
    // The code must already be absent from browser history during requests.
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe("");
    return { ok: true, json: async () => url.endsWith("/handoff")
      ? { token: "session-from-body", auth_method: "google_oauth", is_new_user: false }
      : { user_id: "agent-42", email: "agent@fultongrace.com" } };
  });
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
  global.fetch = originalFetch;
  window.history.replaceState({}, "", "/");
});

async function renderCallback(check) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<StrictMode><AuthCallback onLogin={mockOnLogin} /></StrictMode>);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    check(host);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
}

test("exchanges once in StrictMode, fetches member, stores body token and restores destination", async () => {
  localStorage.setItem("ultradia-post-auth-redirect", "/focus?from=room");
  await renderCallback((host) => {
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({
      method: "POST", body: JSON.stringify({ code: "one-use-code" }),
      cache: "no-store", credentials: "omit",
    }));
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer session-from-body");
    expect(localStorage.getItem("ultradia-token")).toBe("session-from-body");
    expect(mockOnLogin).toHaveBeenCalledWith(expect.objectContaining({ user_id: "agent-42", token: "session-from-body" }));
    expect(mockNavigate).toHaveBeenCalledWith("/focus?from=room", expect.anything());
    expect(localStorage.getItem("ultradia-post-auth-redirect")).toBeNull();
    expect(host.querySelector('[data-testid="shared-sign-in-progress"]')).not.toBeNull();
  });
});

test.each([
  [true, false, "/"], [false, true, "/group-spaces/sober"], [false, false, "/app"],
])("uses each workspace's default without unsafe redirects", async (fulton, sober, dest) => {
  mockFulton = fulton;
  mockSober = sober;
  localStorage.setItem("ultradia-post-auth-redirect", "/\\evil.example");
  await renderCallback(() => expect(mockNavigate).toHaveBeenCalledWith(dest, expect.anything()));
});

test("email exchange preserves invite destination, signup analytics and referral", async () => {
  fetch.mockResolvedValueOnce({ ok: true, json: async () => ({
    token: "email-session", auth_method: "magic_link", is_new_user: true,
    next_path: "/join?program=fulton-grace",
  }) });
  await renderCallback(() => {
    expect(mockNavigate).toHaveBeenCalledWith("/join?program=fulton-grace", expect.anything());
    expect(analytics.accountCreated).toHaveBeenCalledWith(expect.objectContaining({ source: "magic_link" }));
    expect(sessionStorage.getItem("upsprint-stage1-new-member")).toBe("1");
    expect(fetch.mock.calls[2][0]).toMatch(/\/api\/referral\/attribute$/);
  });
});

test("expired or replayed exchange doesn't overwrite an existing session", async () => {
  localStorage.setItem("ultradia-token", "existing-session");
  fetch.mockResolvedValueOnce({ ok: false });
  await renderCallback(() => {
    expect(mockOnLogin).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith("/auth");
    expect(localStorage.getItem("ultradia-token")).toBe("existing-session");
  });
});

test.each(["?token=old-session&user_id=user", "#token=old-session", "#session_id=retired"])(
  "rejects and clears old URL credentials %s", async (suffix) => {
    window.history.replaceState({}, "", "/auth/callback" + suffix);
    await renderCallback(() => {
      expect(fetch).not.toHaveBeenCalled();
      expect(mockOnLogin).not.toHaveBeenCalled();
      expect(mockNavigate).toHaveBeenCalledWith("/auth");
      expect(window.location.href).not.toContain("old-session");
    });
  },
);
