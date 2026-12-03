import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ScheduledRoomsSection from "./ScheduledRoomsSection";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }));
jest.mock("./ScheduleRoomModal", () => () => null);
jest.mock("./CreateRoomNowButton", () => () => null);
jest.mock("@/lib/toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

test("organization rooms are grouped by brokerage and stay read-only for non-owners", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = global.fetch;
  localStorage.setItem("ultradia-token", "session-token");
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      scheduled_rooms: [
        {
          id: "fg-office-hours",
          name: "Office Hours with Peter Moulton",
          organization_name: "Fulton Grace",
          privacy: "private",
          recurrence: { kind: "weekly", days_of_week: [1], start_local_time: "08:00", duration_minutes: 90 },
          next_occurrences: ["2099-04-20T08:00:00Z"],
          share_token: null,
          invitees: [],
        },
        {
          id: "my-room",
          name: "My Focus Room",
          privacy: "shareable",
          recurrence: { kind: "once", first_date: "2099-04-21", duration_minutes: 90 },
          next_occurrences: ["2099-04-21T08:00:00Z"],
          share_token: "my-share-token",
          join_url: "https://example.test/join/my-room",
        },
      ],
    }),
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<ScheduledRoomsSection />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain("Fulton Grace");
    expect(host.textContent).toContain("Office Hours with Peter Moulton");
    expect(host.querySelector('[data-testid="scheduled-room-cancel-fg-office-hours"]')).toBeNull();
    expect(host.querySelector('[data-testid="scheduled-room-invite-fg-office-hours"]')).toBeNull();
    expect(host.querySelector('[data-testid="scheduled-room-copy-fg-office-hours"]')).toBeNull();
    expect(host.querySelector('[data-testid="scheduled-room-cancel-my-room"]')).not.toBeNull();
    await act(async () => host.querySelector('[data-testid="scheduled-room-enter-fg-office-hours"]').click());
    expect(mockNavigate).toHaveBeenCalledWith("/join/fg-office-hours");
  } finally {
    act(() => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    localStorage.clear();
    mockNavigate.mockReset();
  }
});
