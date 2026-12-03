import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PersonalRoomTimer, { PersonalRoomClockProvider, personalRoomTime } from "./PersonalRoomTimer";

const start = Date.parse("2026-11-09T14:00:00Z");
const clock = {
  focus_minutes: 75, focus_ends_at: new Date(start + 75 * 60000).toISOString(),
  ends_at: new Date(start + 90 * 60000).toISOString(),
};

test("wall-clock deadlines retain elapsed time and transition through recovery", () => {
  expect(personalRoomTime(clock, start)).toEqual({ phase: "focus", seconds: 4500, label: "75:00" });
  expect(personalRoomTime(clock, start + 5 * 60000)).toEqual({ phase: "focus", seconds: 4200, label: "70:00" });
  expect(personalRoomTime(clock, start + 75 * 60000)).toEqual({ phase: "recovery", seconds: 900, label: "15:00" });
  expect(personalRoomTime(clock, start + 90 * 60000)).toEqual({ phase: "ended", seconds: 0, label: "0:00" });
});

test("restores the server deadline instead of resetting on mount and exposes failed starts with retry", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = global.fetch;
  jest.useFakeTimers().setSystemTime(start + 5 * 60000);
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValue({ ok: true, json: async () => ({ clock }) });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <PersonalRoomClockProvider roomId="sober-founders"><PersonalRoomTimer /></PersonalRoomClockProvider>,
    ));
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    await act(async () => host.querySelector("button").click());
    expect(host.querySelector('[data-testid="personal-room-countdown"]').textContent).toBe("70:00");
    expect(host.querySelector('[data-testid="personal-room-round"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="personal-room-countdown"]').classList.contains("text-[var(--ink)]")).toBe(true);
    expect(host.querySelector('[data-testid="personal-room-countdown"]').textContent).toBe("70:00");
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({ room_id: "sober-founders" });
    // A suspended tab catches up immediately on return, with no interval drift.
    jest.setSystemTime(start + 76 * 60000);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(host.textContent).toContain("Your recovery");
    expect(host.querySelector('[data-testid="personal-room-countdown"]').textContent).toBe("14:00");
  } finally {
    await act(async () => root.unmount());
    global.fetch = originalFetch;
    localStorage.clear();
    jest.useRealTimers();
  }
});

test("compact room header uses the same deadline without restarting its clock", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const original = global.fetch;
  jest.useFakeTimers().setSystemTime(start + 10 * 60000);
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ clock }) }));
  const host = document.createElement("div");
  const root = createRoot(host);
  const content = compact => <PersonalRoomClockProvider roomId="test-room">
    <PersonalRoomTimer variant={compact ? "compact" : "full"} />
  </PersonalRoomClockProvider>;
  try {
    await act(async () => root.render(content(true)));
    expect(host.querySelector('[data-testid="personal-room-countdown"]').textContent).toBe("65:00");
    expect(host.querySelector("svg")).toBeNull();
    await act(async () => root.render(content(false)));
    expect(host.querySelector('[data-testid="personal-room-countdown"]').textContent).toBe("65:00");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    global.fetch = original;
    localStorage.clear();
    jest.useRealTimers();
  }
});
