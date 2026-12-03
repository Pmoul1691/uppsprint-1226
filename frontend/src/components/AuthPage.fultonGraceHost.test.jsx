import React, { act } from "react";
import { createRoot } from "react-dom/client";
import AuthPage from "./AuthPage";

let mockSearch = "";
const mockNavigate = jest.fn();
const originalFetch = global.fetch;
jest.mock("react-router-dom", () => ({
  useSearchParams: () => [new URLSearchParams(mockSearch)],
  useNavigate: () => mockNavigate,
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
jest.mock("@/lib/fultonGraceHost", () => ({
  isFultonGraceHost: () => true,
  isFultonGraceDevHostOverride: () => true,
}));
jest.mock("@/utils/analytics", () => ({
  __esModule: true,
  default: { formStart: jest.fn(), accountCreated: jest.fn(), closeConvertLead: jest.fn() },
  getReferralCode: () => null,
}));
jest.mock("./ultradia/UltradiaNav", () => () => null);
jest.mock("./ultradia/UltradiaFooter", () => () => null);
jest.mock("./OneDayBrand", () => () => null);
jest.mock("./Logo", () => ({ BrandText: ({ children }) => <span>{children}</span> }));

const renderPage = async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<AuthPage />));
  return { host, root };
};

afterEach(() => {
  localStorage.clear();
  mockNavigate.mockReset();
  mockSearch = "";
  if (originalFetch) global.fetch = originalFetch;
  else delete global.fetch;
});

test("dedicated-host auth uses Fulton Grace branding and carries the dev host flag in email destinations", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  const { host, root } = await renderPage();
  try {
    expect(host.querySelector('[data-testid="auth-logo-home"] img').getAttribute("src")).toBe("/brands/fulton-grace-focus-logo.png");
    expect(host.querySelector('[data-testid="auth-heading"]').textContent).toBe("Sign in to Fulton Grace Focus");
    expect(host.querySelector('img[src="/upsprint-logo-red-dots.svg"]')).toBeNull();
    const email = host.querySelector('[data-testid="auth-email-link-input"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(email, "agent@fultongrace.com");
    await act(async () => {
      email.dispatchEvent(new Event("input", { bubbles: true }));
      email.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="auth-email-link-form"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    const request = global.fetch.mock.calls[0][1];
    expect(JSON.parse(request.body).final_destination).toBe(`${window.location.origin}/?host=fultongrace`);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("host signup copy does not promise a personal trial", async () => {
  mockSearch = "?mode=signup";
  const { host, root } = await renderPage();
  try {
    expect(host.querySelector('[data-testid="auth-heading"]').textContent).toBe("Join Fulton Grace Focus");
    expect(host.textContent).not.toContain("7-day trial");
    expect(host.textContent).toContain("Powered by UpSprint.io");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
