import React, { act } from "react";
import { createRoot } from "react-dom/client";
import TeamsCheckoutModal from "./TeamsCheckoutModal";

jest.mock("@/utils/analytics", () => ({ signupStarted: jest.fn() }));

test("annual checkout shows the 50-seat threshold and $6,000 minimum purchase", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const previousFetch = global.fetch;
  global.fetch = jest.fn((url, options) => {
    const { seat_count: seats, billing_period: period } = JSON.parse(options.body);
    const per = period === "annual" ? (seats >= 50 ? 120 : 145) : (seats >= 50 ? 10 : 15);
    return Promise.resolve({ ok: true, json: async () => ({
      seat_count: seats, billing_period: period,
      per_seat_display: `$${per}`, total_display: `$${(seats * per).toLocaleString("en-US")}`,
    }) });
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = async (seats) => {
    await act(async () => {
      root.render(<TeamsCheckoutModal open onClose={() => {}} user={{ user_id: "owner" }} initialSeatCount={seats} />);
    });
  };
  try {
    await render(49);
    const annual = [...container.querySelectorAll("button")]
      .find((button) => button.textContent.toLowerCase().includes("annual"));
    await act(async () => annual.click());
    expect(container.textContent).toContain("Add 1 more seat to unlock $120 per seat / year.");
    await render(50);
    expect(container.textContent).toContain("50+ · $120 / person / year");
    expect(container.textContent).toContain("$6,000");
    expect(JSON.parse(global.fetch.mock.calls.at(-1)[1].body)).toEqual({
      seat_count: 50, billing_period: "annual",
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    global.fetch = previousFetch;
  }
});
