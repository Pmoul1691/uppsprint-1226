import React, { act } from "react";
import { createRoot } from "react-dom/client";
import WeeklyProgressReport from "./WeeklyProgressReport";
import { businessRequest } from "./businessApi";

jest.mock("./businessApi", () => ({ businessRequest: jest.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const flush = async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};

const mount = async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<WeeklyProgressReport />); });
  return { container, root };
};

const sample = {
  account_name: "Northwind Studio",
  scope_label: "Sponsored members",
  period: { start: "2025-03-03", end: "2025-03-09", timezone: "America/Los_Angeles", label: "March 3 to March 9" },
  privacy: { suppressed: false, minimum_contributors: 5, message: "" },
  metrics: {
    sponsored_members: 18, participating_members: 11, participation_percent: 61,
    sprints_completed: 43, active_focus_minutes: 735, commitments_completed: 29, repeat_participants: 7,
  },
  comparison: { participating_members_change: 2, sprints_completed_change: null, commitments_completed_change: -3 },
  email: { enabled: true, schedule: "Monday at 08:00", settings_url: "/settings/notifications" },
  definitions: ["A sprint is a completed focus session."],
};

afterEach(() => {
  document.body.innerHTML = "";
  jest.clearAllMocks();
});

test("loads the account-scoped weekly report and handles null values without converting them to zero", async () => {
  businessRequest.mockResolvedValueOnce({
    ...sample,
    metrics: { ...sample.metrics, participating_members: null, active_focus_minutes: null },
  });
  const { container, root } = await mount();
  await flush();
  expect(businessRequest).toHaveBeenCalledWith("/api/business/weekly-report");
  expect(container.querySelector('[data-testid="weekly-metric-participating_members"]').textContent).toContain("Not available");
  expect(container.querySelector('[data-testid="weekly-metric-active_focus_minutes"]').textContent).toContain("Not available");
  expect(container.querySelector('[data-testid="weekly-report-period"]').textContent).toContain("America/Los_Angeles");
  expect(container.querySelector('[data-testid="link-weekly-email-settings"]').getAttribute("href")).toBe("/settings/notifications");
  expect(container.textContent).toContain("Email and in-app views use the same shared summary.");
  await act(async () => root.unmount());
});

test("suppressed report hides all activity values and explains the privacy minimum", async () => {
  businessRequest.mockResolvedValueOnce({
    ...sample,
    privacy: { suppressed: true, minimum_contributors: 5, message: "Activity is withheld until the group reaches the privacy threshold." },
  });
  const { container, root } = await mount();
  await flush();
  expect(container.querySelector('[data-testid="weekly-report-suppressed"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="weekly-report-metrics"]')).toBeNull();
  expect(container.textContent).toContain("Activity is withheld until the group reaches the privacy threshold.");
  expect(container.textContent).toContain("At least 5 contributors");
  expect(container.textContent).not.toContain("735");
  await act(async () => root.unmount());
});

test("403 hides the report and 409 gives business setup guidance", async () => {
  const forbidden = Object.assign(new Error("Forbidden"), { status: 403 });
  businessRequest.mockRejectedValueOnce(forbidden);
  const unauthorized = await mount();
  await flush();
  expect(unauthorized.container.querySelector('[data-testid="weekly-progress-report"]')).toBeNull();
  await act(async () => unauthorized.root.unmount());

  const setupRequired = Object.assign(new Error("Conflict"), { status: 409 });
  businessRequest.mockRejectedValueOnce(setupRequired);
  const needsSetup = await mount();
  await flush();
  expect(needsSetup.container.textContent).toContain("Complete the business setup");
  expect(needsSetup.container.querySelector('[data-testid="button-retry-weekly-report"]')).not.toBeNull();
  await act(async () => needsSetup.root.unmount());
});

test("renders retry after a load error and retries the endpoint", async () => {
  businessRequest.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(sample);
  const { container, root } = await mount();
  await flush();
  expect(container.querySelector('[data-testid="weekly-report-error"]')).not.toBeNull();
  await act(async () => { container.querySelector('[data-testid="button-retry-weekly-report"]').click(); });
  await flush();
  expect(businessRequest).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[data-testid="weekly-report-metrics"]')).not.toBeNull();
  await act(async () => root.unmount());
});
