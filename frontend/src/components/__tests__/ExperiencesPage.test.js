import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));
jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

import { authFetch } from "@/lib/queryClient";
import ExperiencesPage from "../ExperiencesPage";

const listResponse = {
  team: { team_id: "team-1", team_name: "North Star", is_admin: false },
  experiences: [{
    experience_id: "exp-1", team_id: "team-1", team_name: "North Star",
    title: "A quiet hour", summary: "Make room for the work that matters.",
    description: "One focused hour together.", audience: "Everyone",
    status: "published", availability: "active", enrollment_status: "not_joined",
    participant_count: 2, is_admin: false, accent: "sage",
    destination: { type: "none", available: true },
  }],
};

const renderPage = async (user = { id: "member-1" }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ExperiencesPage user={user} />
      </QueryClientProvider>
    );
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return { container, root };
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockReset();
});

test("members can successfully join an experience", async () => {
  let joined = false;
  authFetch.mockImplementation((path) => {
    const experience = {
      ...listResponse.experiences[0],
      enrollment_status: joined ? "active" : "not_joined",
    };
    if (path === "/api/experiences") {
      return Promise.resolve({ ...listResponse, experiences: [experience] });
    }
    if (path === "/api/experiences/exp-1/join") {
      joined = true;
      return Promise.resolve({ experience: { ...experience, enrollment_status: "active" } });
    }
    return Promise.resolve({ experience: listResponse.experiences[0] });
  });
  const { container, root } = await renderPage();
  await act(async () => container.querySelector('[data-testid="button-join-experience-exp-1"]').click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(authFetch).toHaveBeenCalledWith("/api/experiences/exp-1/join", { method: "POST", body: undefined });
  expect(container.textContent).toContain("You’re taking part");
  await act(async () => root.unmount());
});

test("global admin status does not grant team-admin controls", async () => {
  authFetch.mockResolvedValue(listResponse);
  const { container, root } = await renderPage({ id: "global-admin", is_admin: true });
  expect(container.querySelector('[data-testid="button-create-experience"]')).toBeNull();
  await act(async () => root.unmount());
});

test("detail dialog is labelled and closes with Escape", async () => {
  authFetch.mockImplementation((path) => {
    if (path === "/api/experiences") return Promise.resolve(listResponse);
    return Promise.resolve({ experience: listResponse.experiences[0] });
  });
  const { container, root } = await renderPage();
  await act(async () => {
    container.querySelector('[data-testid="button-inspect-experience-exp-1"]').click();
  });
  const dialog = container.querySelector('[data-testid="experience-detail-dialog"]');
  expect(dialog?.getAttribute("role")).toBe("dialog");
  expect(dialog?.getAttribute("aria-labelledby")).toBe("experience-detail-title");
  expect(container.querySelector('[aria-label="Close experience details"]')).toBeTruthy();
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(container.querySelector('[data-testid="experience-detail-dialog"]')).toBeNull();
  await act(async () => root.unmount());
});