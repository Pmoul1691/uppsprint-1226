import React, { act } from "react";
import { createRoot } from "react-dom/client";

jest.mock("./SprintPlansPage", () => () => <div data-testid="goal-plan">Goal plan content</div>);
jest.mock("./OperatingPlansPage", () => () => <div data-testid="operating-plan">Operating plan content</div>);

import PlansPage from "./PlansPage";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test("switches between goal and operating plans without creating a new entity", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <PlansPage
        sprintPlansEnabled
        operatingPlansEnabled
        isDarkMode={false}
        user={{ user_id: "member-1" }}
        setActiveTab={jest.fn()}
      />
    );
  });

  expect(container.querySelector('[data-testid="goal-plan"]')).toBeTruthy();
  const operatingButton = Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === "Operating plan");
  await act(async () => operatingButton.click());
  expect(container.querySelector('[data-testid="operating-plan"]')).toBeTruthy();
  expect(operatingButton.getAttribute("aria-pressed")).toBe("true");

  await act(async () => root.unmount());
  container.remove();
});