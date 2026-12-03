import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockAuthFetch = jest.fn();
jest.mock("../../lib/queryClient", () => ({ authFetch: (...args) => mockAuthFetch(...args) }));
import GoalPlanDueWork from "./GoalPlanDueWork";

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.clearAllMocks();
});

test("shows server-ordered due objectives and opens Plans without creating commitments", async () => {
  mockAuthFetch.mockResolvedValue({ objectives: [
    { objective_id: "a", objective: "First action", source_goal: "Launch course", urgency: "High" },
    { objective_id: "b", objective: "Second action", source_goal: "Save deposit", urgency: "Low" },
  ] });
  const setActiveTab = jest.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><GoalPlanDueWork userId="u1" setActiveTab={setActiveTab} /></QueryClientProvider>);
  });
  await act(async () => { await flush(); });
  expect([...container.querySelectorAll("ol li")].map((node) => node.textContent)).toEqual(expect.arrayContaining(["HighLaunch courseFirst action", "LowSave depositSecond action"]));
  await act(async () => container.querySelector("[data-testid='goal-plan-open-plans']").click());
  expect(setActiveTab).toHaveBeenCalledWith("Plans");
});

test("does not render when today endpoint returns feature-off 404", async () => {
  mockAuthFetch.mockRejectedValue(Object.assign(new Error("off"), { status: 404 }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><GoalPlanDueWork userId="u1" setActiveTab={jest.fn()} /></QueryClientProvider>);
  });
  await act(async () => { await flush(); });
  expect(container.querySelector("[data-testid='goal-plan-due-work']")).toBeNull();
});