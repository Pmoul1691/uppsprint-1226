import React, { act } from "react";
import { createRoot } from "react-dom/client";

const mockAuthenticatedFetch = jest.fn();
jest.mock("@/utils/session-handler", () => ({
  authenticatedFetch: (...args) => mockAuthenticatedFetch(...args),
}));
jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
}), { virtual: true });
jest.mock("@/lib/toast", () => ({
  toast: { success: jest.fn() },
}));

import ProjectsPage from "./ProjectsPage";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const setValue = (element, value) => {
  const descriptor = Object.getOwnPropertyDescriptor(
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype,
    "value"
  );
  descriptor.set.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

afterEach(() => {
  mockAuthenticatedFetch.mockReset();
  document.body.innerHTML = "";
});

test("keeps Project actions reviewable until the member applies them", async () => {
  mockAuthenticatedFetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        proposal: {
          project_name: "Clear the garage",
          outcome_summary: "Both cars fit inside.",
          actions: [
            {
              action_id: "action-1",
              title: "Sort loose items",
              description: "Everything is grouped.",
              estimated_minutes: 45,
              timeframe: "This week",
              target_date: "2026-09-02",
              priority: "medium",
            },
          ],
        },
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        project: { project_id: "project-1", name: "Clear the garage", open_count: 1 },
        commitments: ["commitment-1"],
        count: 1,
      }),
    });

  const onApplied = jest.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<ProjectsPage projects={[]} onApplied={onApplied} setActiveTab={jest.fn()} />);
  });

  await act(async () => {
    Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "New Project")
      .click();
  });
  const textarea = container.querySelector("#project-description");
  await act(async () => setValue(textarea, "Clean and organize the garage."));
  await act(async () => {
    container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });

  expect(container.querySelector('[data-testid="project-review"]')).toBeTruthy();
  expect(container.textContent).toContain("Nothing changes until you review");
  expect(mockAuthenticatedFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent.includes("Apply 1 Commitment"))
      .click();
    await Promise.resolve();
  });

  expect(container.querySelector('[data-testid="project-applied"]')).toBeTruthy();
  expect(mockAuthenticatedFetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mockAuthenticatedFetch.mock.calls[1][1].body)).toEqual({
    apply_id: expect.any(String),
    name: "Clear the garage",
    actions: [{
      title: "Sort loose items",
      description: "Everything is grouped.",
      estimated_minutes: 45,
      timeframe: "This week",
      target_date: "2026-09-02",
    }],
  });
  expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ count: 1 }));

  await act(async () => root.unmount());
});