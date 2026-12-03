import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PartnerProgramPage from "./PartnerProgramPage";
jest.mock("@/components/FultonGraceRooms", () => ({ __esModule: true, default: () => null, FultonGraceJoinButton: () => null }));
import { authFetch } from "@/lib/queryClient";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ slug: "fulton-grace" }),
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));
jest.mock("./PartnerAdminWorkspace", () => ({
  __esModule: true,
  default: () => null,
  BrokerageExecutionSummary: () => null,
}));

test("signed-out Fulton Grace restores its illustrated homepage without changing sign-in, codes or roles", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      organization_id: 55,
      slug: "fulton-grace",
      program_style: "brokerage",
      branding_mode: "white_label",
      name: "Fulton Grace",
      logo_url: "/brands/fulton-grace-focus-logo.png",
      primary_color: "#043B87",
      labels: { member: "Agent", mentor: "Team Lead", admin: "Leadership" },
      office_hours_label: "Office hours: Tue and Thu, 8:00 AM CT",
    }),
  });
  authFetch.mockResolvedValue({ organizations: [] });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
    root.render(<PartnerProgramPage user={null} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain("Make room for the work that grows your business.");
    expect(host.textContent).toContain("Sign in with your @fultongrace.com email.");
    expect(host.querySelector('[data-testid="fulton-grace-hero-room"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-testid="fulton-grace-sample-agent"]')).toHaveLength(4);
    expect(host.querySelectorAll('[data-testid^="fulton-grace-step-"]')).toHaveLength(3);
    expect(host.querySelectorAll('[data-testid="fulton-grace-sample-leader-row"]')).toHaveLength(3);
    expect(host.textContent).toContain("Office hours: Tue and Thu, 8:00 AM CT");
    expect(host.textContent).toContain("verified work email");
    expect(host.querySelector('[name="partner-role"]')).toBeNull();
    expect(host.querySelector('[data-testid="link-join-fulton-grace"]')).toBeNull();
    expect(host.textContent).not.toMatch(/student|scoreboard|surveillance/i);
    await act(async () => host.querySelector('[data-testid="button-public-entry-action"]').click());
    expect(mockNavigate).toHaveBeenCalledWith("/auth?mode=login&redirect=%2Fjoin%3Fprogram%3Dfulton-grace");
  } finally {
    act(() => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    authFetch.mockReset();
    mockNavigate.mockReset();
  }
});

test.each([
  ["admin", "/app"],
  ["mentor", "/"],
])("Fulton Grace %s dashboard links back to Today on the appropriate host", async (role, expectedPath) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      organization_id: 55, slug: "fulton-grace", program_style: "brokerage",
      branding_mode: "white_label", name: "Fulton Grace", primary_color: "#043B87",
      labels: { member: "Agent", mentor: "Team Lead", admin: "Leadership" },
    }),
  });
  authFetch.mockResolvedValue({
    organizations: [{
      organization: { organization_id: 55, slug: "fulton-grace" },
      membership: { role },
    }],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<PartnerProgramPage user={{ user_id: "member-1" }} dedicatedHost={expectedPath === "/"} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[data-testid="fulton-grace-back-to-today"]')?.getAttribute("href")).toBe(expectedPath);
  } finally {
    act(() => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    authFetch.mockReset();
  }
});
