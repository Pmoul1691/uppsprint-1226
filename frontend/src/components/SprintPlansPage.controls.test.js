import React, { act } from "react";
import { createRoot } from "react-dom/client";

const mockAuthenticatedFetch = jest.fn();
const mockNavigate = jest.fn();
jest.mock("../utils/session-handler", () => ({ authenticatedFetch: (...args) => mockAuthenticatedFetch(...args) }));
jest.mock("../lib/toast", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }), { virtual: true });

import SprintPlansPage, { FeasibilityGate, PlanSwitcher, isCurrentPlanHydration } from "./SprintPlansPage";

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const changeValue = (element, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set;
  setter.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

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

test("switcher selects an existing plan and Start another has no archive side effect", async () => {
  const onSelect = jest.fn();
  const onStartAnother = jest.fn();
  const plans = [{ plan_id: "one", goal: "First goal" }, { plan_id: "two", goal: "Second goal" }];
  await act(async () => root.render(<PlanSwitcher plans={plans} selectedPlanId="one" onSelect={onSelect} onStartAnother={onStartAnother} />));
  await act(async () => {
    container.querySelector("[data-testid='plan-switcher-option-two']").click();
  });
  expect(onSelect).toHaveBeenCalledWith(plans[1]);
  await act(async () => container.querySelector("[data-testid='plan-switcher-start-another']").click());
  expect(onStartAnother).toHaveBeenCalledTimes(1);
  expect(mockAuthenticatedFetch).not.toHaveBeenCalled();
});

test("Start another remains in intake without triggering a second list load", async () => {
  mockAuthenticatedFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ plans: [{ plan_id: "p1", goal: "Existing plan", status: "active" }] }),
  });
  await act(async () => root.render(<SprintPlansPage user={{ user_id: "u1" }} setActiveTab={jest.fn()} />));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(container.querySelector("[data-testid='sprint-plans-timeline']")).not.toBeNull();
  await act(async () => container.querySelector("[data-testid='plan-start-another']").click());
  expect(container.querySelector("[data-testid='sprint-plans-intake']")).not.toBeNull();
  expect(mockAuthenticatedFetch).toHaveBeenCalledTimes(1);
});

test("a stale A hydration cannot replace the later selected B plan", () => {
  expect(isCurrentPlanHydration(1, 2, "b", "a")).toBe(false);
  expect(isCurrentPlanHydration(2, 2, "b", "b")).toBe(true);
});

test("A generation resolving after selecting B cannot reclaim the editing context", async () => {
  const generateA = deferred();
  const planA = { plan_id: "a", goal: "Plan A", status: "active", target_date: "2099-01-01", days_per_week: 3 };
  const planB = { plan_id: "b", goal: "Plan B", status: "active", target_date: "2099-01-01", days_per_week: 3 };
  mockAuthenticatedFetch.mockImplementation((url, options = {}) => {
    if (url.endsWith("/list")) return Promise.resolve(response({ plans: [planA, planB] }));
    if (url.endsWith("/a/generate") && options.method === "POST") return generateA.promise;
    if (url.endsWith("/b")) return Promise.resolve(response({ plan: planB }));
    throw new Error(`Unexpected request: ${url}`);
  });
  await act(async () => root.render(<SprintPlansPage user={{ user_id: "u1" }} />));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await act(async () => container.querySelector("[data-testid='plan-regenerate']").click());
  await act(async () => container.querySelector("[data-testid='plan-switcher-option-b']").click());
  expect(container.textContent).toContain("Plan B");
  await act(async () => generateA.resolve(response({ plan: { ...planA, goal: "Stale generated A" } })));
  expect(container.querySelector("[data-testid='sprint-plans-timeline']").textContent).toContain("Plan B");
  expect(container.textContent).not.toContain("Stale generated A");
});

test("create resolving after Start another cannot leave intake or start generation", async () => {
  const create = deferred();
  const existing = { plan_id: "existing", goal: "Existing", status: "active", target_date: "2099-01-01", days_per_week: 3 };
  mockAuthenticatedFetch.mockImplementation((url, options = {}) => {
    if (url.endsWith("/list")) return Promise.resolve(response({ plans: [existing] }));
    if (url.endsWith("/api/sprint-plans") && options.method === "POST") return create.promise;
    throw new Error(`Unexpected request: ${url}`);
  });
  await act(async () => root.render(<SprintPlansPage user={{ user_id: "u1" }} />));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await act(async () => container.querySelector("[data-testid='plan-start-another']").click());
  await act(async () => {
    const goal = container.querySelector("[data-testid='intake-goal']");
    changeValue(goal, "A brand new goal");
    const date = container.querySelector("[data-testid='intake-target-date']");
    changeValue(date, "2099-12-31");
  });
  await act(async () => container.querySelector("[data-testid='intake-submit']").click());
  expect(container.querySelector("[data-testid='sprint-plans-generating']")).not.toBeNull();
  await act(async () => container.querySelector("[data-testid='plan-switcher-start-another']").click());
  await act(async () => create.resolve(response({ plan: { plan_id: "new", goal: "A brand new goal", status: "draft" } })));
  expect(container.querySelector("[data-testid='sprint-plans-intake']")).not.toBeNull();
  expect(container.querySelector("[data-testid='plan-switcher-option-existing']")).not.toBeNull();
  expect(mockAuthenticatedFetch.mock.calls.filter(([url]) => url.includes("/generate"))).toHaveLength(0);
});

test("the current create operation preserves and selects its newly generated plan", async () => {
  const draft = { plan_id: "new", goal: "Current new goal", status: "draft", target_date: "2099-12-31", days_per_week: 3 };
  const active = { ...draft, status: "active" };
  mockAuthenticatedFetch.mockImplementation((url, options = {}) => {
    if (url.endsWith("/list")) return Promise.resolve(response({ plans: [] }));
    if (url.endsWith("/api/sprint-plans") && options.method === "POST") return Promise.resolve(response({ plan: draft }));
    if (url.endsWith("/new/generate")) return Promise.resolve(response({ plan: active }));
    if (url.endsWith("/new")) return Promise.resolve(response({ plan: active }));
    throw new Error(`Unexpected request: ${url}`);
  });
  await act(async () => root.render(<SprintPlansPage user={{ user_id: "u1" }} />));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await act(async () => {
    changeValue(container.querySelector("[data-testid='intake-goal']"), "Current new goal");
    changeValue(container.querySelector("[data-testid='intake-target-date']"), "2099-12-31");
  });
  await act(async () => container.querySelector("[data-testid='intake-submit']").click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(container.querySelector("[data-testid='sprint-plans-timeline']").textContent).toContain("Current new goal");
  expect(container.querySelector("[data-testid='plan-switcher-option-new']").getAttribute("aria-pressed")).toBe("true");
});

test("pending action urgency override PATCHes and adopts returned plan", async () => {
  const onPlan = jest.fn();
  mockAuthenticatedFetch.mockResolvedValue({ ok: true, json: async () => ({ plan: { plan_id: "p1", pending_objectives: [] } }) });
  await act(async () => root.render(
    <FeasibilityGate
      plan={{ plan_id: "p1", feasibility: { verdict: "unrealistic" }, pending_objectives: [{ pending_objective_id: "po1", objective: "Call three prospects", urgency: "Low" }] }}
      onConfirm={jest.fn()} onRevise={jest.fn()} onPlan={onPlan} navigate={jest.fn()}
    />
  ));
  await act(async () => {
    const select = container.querySelector("[data-testid='pending-objective-urgency-po1']");
    select.value = "High";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(mockAuthenticatedFetch).toHaveBeenCalledWith(
    expect.stringContaining("/api/sprint-plans/p1/pending-objectives/po1"),
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ urgency: "High" }) }),
    expect.any(Function)
  );
  expect(onPlan).toHaveBeenCalledWith({ plan_id: "p1", pending_objectives: [] });
});