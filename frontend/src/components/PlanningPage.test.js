import React, { act } from "react";
import { createRoot } from "react-dom/client";

jest.mock("@/lib/toast", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

import PlanningPage from "./PlanningPage";

global.IS_REACT_ACT_ENVIRONMENT = true;

const roots = [];

const renderPage = async (props = {}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  const setActiveTab = jest.fn();
  const onProjectApplied = jest.fn();
  await act(async () => {
    root.render(
      <PlanningPage
        isDarkMode={false}
        user={{ user_id: "user-1" }}
        setActiveTab={setActiveTab}
        onProjectApplied={onProjectApplied}
        {...props}
      />
    );
  });
  return { container, setActiveTab, onProjectApplied };
};

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  document.body.innerHTML = "";
  sessionStorage.clear();
  jest.restoreAllMocks();
});

test("presents Projects and Plans as distinct, keyboard-operable paths", async () => {
  const { container } = await renderPage();
  const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
  expect(tabs.map((tab) => tab.textContent.trim())).toEqual(["Projects", "Plans"]);
  expect(tabs[0].getAttribute("aria-selected")).toBe("true");

  await act(async () => tabs[1].click());
  expect(container.textContent).toContain("Make $100,000 this year");
  expect(container.textContent).toContain("Complete my certification by December");
  expect(container.textContent).toContain("Your saved Sprint Plans and My Plan records stay where they are");
});

test("disabled plan workspaces cannot navigate to a redirect dead end", async () => {
  const { container, setActiveTab } = await renderPage({
    sprintPlansEnabled: false,
    operatingPlansEnabled: false,
  });
  const plansTab = Array.from(container.querySelectorAll('[role="tab"]'))
    .find((tab) => tab.textContent.trim() === "Plans");
  await act(async () => plansTab.click());

  const unavailable = Array.from(container.querySelectorAll("button"))
    .filter((button) => button.textContent.trim() === "Not available yet");
  expect(unavailable).toHaveLength(2);
  expect(unavailable.every((button) => button.disabled)).toBe(true);
  expect(container.textContent).toContain("My Plan is not available for this account yet");
  expect(setActiveTab).not.toHaveBeenCalled();
});

test("enabled plan choices preserve goal type and open their existing workspaces", async () => {
  const { container, setActiveTab } = await renderPage({
    sprintPlansEnabled: true,
    operatingPlansEnabled: true,
  });
  const plansTab = Array.from(container.querySelectorAll('[role="tab"]'))
    .find((tab) => tab.textContent.trim() === "Plans");
  await act(async () => plansTab.click());
  const openGoalButtons = Array.from(container.querySelectorAll("button"))
    .filter((button) => button.textContent.trim() === "Open goal planner");

  await act(async () => openGoalButtons[1].click());
  expect(sessionStorage.getItem("ultradia-plan-goal-type")).toBe("educational");
  expect(setActiveTab).toHaveBeenCalledWith("Sprint Plans");

  const myPlan = Array.from(container.querySelectorAll("button"))
    .find((button) => button.textContent.includes("Open My Plan"));
  await act(async () => myPlan.click());
  expect(setActiveTab).toHaveBeenCalledWith("My Plan");
});

test("reviews and applies only selected edited Project actions", async () => {
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        proposal: {
          project_name: "Clean the garage",
          summary: "Make room for the bikes.",
          actions: [
            { action_id: "a1", title: "Sort tools", description: "Group them.", estimated_minutes: 30, target_date: "2026-09-01", timeframe: "This week" },
            { action_id: "a2", title: "Donate extras", description: "Box donations.", estimated_minutes: 45, target_date: null, timeframe: "Next week" },
          ],
        },
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ count: 1, project: { name: "Clean the garage" } }),
    });
  const { container, onProjectApplied } = await renderPage();
  const textarea = container.querySelector('[data-testid="project-description"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set;
    setter.call(textarea, "Clean the garage and make room for the bikes");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    container.querySelector('[data-testid="project-generate"]').click();
    await Promise.resolve();
    await Promise.resolve();
  });

  const checks = container.querySelectorAll('input[type="checkbox"]');
  await act(async () => checks[1].click());
  await act(async () => {
    container.querySelector('[data-testid="project-apply"]').click();
    await Promise.resolve();
  });

  const applyBody = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(applyBody.actions).toHaveLength(1);
  expect(applyBody.actions[0].title).toBe("Sort tools");
  expect(applyBody.actions[0]).not.toHaveProperty("action_id");
  expect(onProjectApplied).toHaveBeenCalledTimes(1);
});