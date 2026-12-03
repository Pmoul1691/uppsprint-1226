import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PartnerJoinPage from "./PartnerJoinPage";
import { authFetch } from "@/lib/queryClient";

const mockNavigate = jest.fn();
let mockSearch = "?program=fulton-grace";
const originalFetch = global.fetch;
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: "/join", search: mockSearch }),
  Navigate: ({to, replace}) => { mockNavigate(to, {replace}); return null; },
}));
jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));

const renderPage = async (user, onUserRefresh) => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<PartnerJoinPage user={user} onUserRefresh={onUserRefresh} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { host, root };
};
const setInputValue = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
};

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      slug: "fulton-grace",
      name: "Fulton Grace",
      program_style: "brokerage",
      branding_mode: "white_label",
      primary_color: "#043B87",
      logo_url: "/brands/fulton-grace-focus-logo.png",
      labels: { member: "Agent" },
    }),
  });
});

afterEach(() => {
  localStorage.clear();
  mockNavigate.mockReset();
  authFetch.mockReset();
  mockSearch = "?program=fulton-grace";
  if (originalFetch) global.fetch = originalFetch;
  else delete global.fetch;
});

test("Fulton Grace refuses nonmembers without showing a code field or role picker", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockResolvedValue({ slug: "fulton-grace", program_style: "brokerage", branding_mode: "white_label" });
  const refreshUser = jest.fn();
  const { host, root } = await renderPage({ user_id: "agent-1" }, refreshUser);
  try {
    expect(authFetch).toHaveBeenCalledWith("/api/partner-organizations/mine");
    expect(host.textContent).toContain("This site is for Fulton Grace agents. Sign in with your @fultongrace.com email.");
    expect(host.querySelectorAll("input")).toHaveLength(0);
    expect(host.querySelector("select")).toBeNull();
    expect(host.querySelector('[data-testid="fulton-grace-try-sign-in"]').textContent).toBe("Sign out and try again");
    expect(authFetch.mock.calls.some(([path]) => path.includes("codes"))).toBe(false);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("a brokerage's public metadata drives join copy, role label, color, and logo for any organization slug", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockSearch = "?program=harbor-realty";
  global.fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      slug: "harbor-realty",
      name: "Harbor Realty",
      program_style: "brokerage",
      primary_color: "#15605B",
      logo_url: "/brands/harbor-realty.png",
      labels: { member: "Associate" },
    }),
  });
  authFetch.mockResolvedValue({ slug: "harbor-realty", program_style: "brokerage" });
  const { host, root } = await renderPage({ user_id: "associate-1" });
  try {
    expect(host.querySelector("main").style.getPropertyValue("--accent")).toBe("#15605B");
    expect(host.querySelector('img[src="/brands/harbor-realty.png"]')).not.toBeNull();
    expect(host.textContent).toContain("Use the access code shared by Harbor Realty leadership.");
    expect(host.textContent).toContain("Associate");
    await act(async () => host.querySelector('input[name="partner-role"][value="member"]').click());
    await act(async () => setInputValue(host.querySelector('[data-testid="input-partner-code"]'), "HARBOR-REALTY-member-MiXeD"));
    await act(async () => host.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(authFetch).toHaveBeenCalledWith("/api/partner-organizations/codes/redeem", {
      method: "POST",
      body: JSON.stringify({ code: "harbor-realty-member-MiXeD" }),
    });
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("sign-in keeps the Fulton Grace program return context", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { host, root } = await renderPage(null);
  try {
    expect(host.querySelectorAll("input")).toHaveLength(0);
    await act(async () => host.querySelector('[data-testid="fulton-grace-try-sign-in"]').click());
    expect(mockNavigate).toHaveBeenCalledWith("/auth?mode=login&redirect=%2Fjoin%3Fprogram%3Dfulton-grace");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("an admitted Fulton Grace member goes straight to Today", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockResolvedValue({organizations: [{
    organization: {slug: "fulton-grace"}, membership: {role: "member", status: "active"},
  }]});
  const {host, root} = await renderPage({user_id: "verified-agent"});
  try {
    expect(mockNavigate).toHaveBeenCalledWith("/app", {replace: true});
    expect(host.querySelector("input")).toBeNull();
  } finally { act(() => root.unmount()); host.remove(); }
});
