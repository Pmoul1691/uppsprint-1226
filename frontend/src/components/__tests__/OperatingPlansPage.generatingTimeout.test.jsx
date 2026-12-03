import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

import OperatingPlansPage from "../OperatingPlansPage";
import { authenticatedFetch } from "@/utils/session-handler";

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });
jest.mock("@/utils/session-handler", () => ({
  authenticatedFetch: jest.fn(),
}));
jest.mock("@/lib/toast", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));
jest.mock("../OperatingPlanTemplate", () => () => null);
jest.mock("recharts", () => ({
  FunnelChart: () => null,
  Funnel: () => null,
  LabelList: () => null,
  Cell: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }) => <>{children}</>,
}));

const generatingPlan = {
  plan_id: "generating-plan",
  user_id: "user-1",
  status: "generating",
  plan_kind: "generic",
  source: {},
};

test("a hanging status poll exits the generating screen after the fixed deadline", async () => {
  jest.useFakeTimers();
  localStorage.clear();
  authenticatedFetch
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ plans: [generatingPlan] }),
    })
    .mockImplementation(() => new Promise(() => {}));

  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <OperatingPlansPage user={{ user_id: "user-1" }} />
    );
  });
  expect(container.textContent).toContain("Designing your plan");

  await act(async () => {
    jest.advanceTimersByTime(60_001);
  });

  expect(container.textContent).toContain("Reverse-engineer your income goal");
  expect(container.textContent).not.toContain("Designing your plan");
  await act(async () => {
    root.unmount();
  });
  jest.useRealTimers();
});