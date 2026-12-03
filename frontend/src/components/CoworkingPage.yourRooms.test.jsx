import React, { act } from "react";
import { createRoot } from "react-dom/client";
import CoworkingPage, { YourRoomsSection } from "./CoworkingPage";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ hash: "" }),
}));
jest.mock("./SprintSyncWidget", () => () => null);
jest.mock("./SprintRecapModal", () => ({ SprintRecapInline: () => null }));
jest.mock("./CreateRoomNowButton", () => () => null);
jest.mock("./ultradia/CoworkRoomMockup", () => () => null);
jest.mock("./LiveCounter", () => () => null);
jest.mock("./coworking/PresencePanel", () => () => null);
jest.mock("./coworking/LiveRoomsSection", () => () => null);
jest.mock("./coworking/CoworkHistorySection", () => () => null);
jest.mock("./community/CircleLayer", () => ({ MemberCircleBoards: () => null }));
jest.mock("./community/CollapsibleMemberCard", () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
  MemberCardTitle: ({ children }) => <span>{children}</span>,
}));
jest.mock("./FultonGraceRooms", () => ({ __esModule: true, default: () => null }));

test.each(["restricted", "error"])("does not request the public Room catalogue while Fulton Grace access is %s", async (accessState) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem("ultradia-token", "test-token");
  const originalFetch = global.fetch;
  const requested = [];
  global.fetch = jest.fn(async (url) => {
    requested.push(String(url));
    if (String(url).endsWith("/api/fulton-grace/rooms")) {
      if (accessState === "error") throw new Error("restricted access lookup failed");
      return { ok: true, json: async () => ({ restricted: true, is_member: false, rooms: [] }) };
    }
    return { ok: true, json: async () => ({}) };
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<CoworkingPage isDarkMode={false} user={{ user_id: "visitor" }} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(requested.some((url) => url.includes("/api/coworking/overview"))).toBe(false);
    expect(requested.some((url) => url.includes("/api/scheduled-rooms"))).toBe(false);
  } finally {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    global.fetch = originalFetch;
  }
});

test("YourRoomsSection separates organization rooms, restricts invites, and preserves personal room actions", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const rooms = [
    {
      id: "personal-room",
      name: "My Sprint Room",
      join_url: "/join/personal-room?t=personal-share",
      share_token: "personal-share",
      next_occurrences: ["2099-05-20T08:00:00Z"],
    },
    {
      id: "fg-office-hours",
      name: "Office Hours with Peter Moulton",
      organization_id: 42,
      organization_name: "Fulton Grace",
      next_occurrences: ["2099-05-21T08:00:00Z"],
    },
  ];
  try {
    await act(async () => root.render(<YourRoomsSection rooms={rooms} loaded isDarkMode={false} />));
    expect(host.querySelector('[data-testid="your-rooms-org-42"] h2').textContent).toBe("Fulton Grace");
    expect(host.querySelector('[data-testid="your-rooms-org-42"]').textContent).toContain("Members only");
    expect(host.querySelector('[data-testid="your-room-fg-office-hours"]').textContent).toContain("Office Hours with Peter Moulton");
    expect(host.querySelector('[data-testid="your-room-rejoin-fg-office-hours"]').textContent).toContain("Join room");
    expect(host.querySelector('[data-testid="your-room-copy-fg-office-hours"]')).toBeNull();
    expect(host.querySelector('[data-testid="your-room-rejoin-personal-room"]').textContent).toContain("Rejoin");
    expect(host.querySelector('[data-testid="your-room-copy-personal-room"]').textContent).toContain("Copy invite");
    await act(async () => host.querySelector('[data-testid="your-room-rejoin-fg-office-hours"]').click());
    expect(mockNavigate).toHaveBeenCalledWith("/join/fg-office-hours?enter=1");
  } finally {
    act(() => root.unmount());
    host.remove();
    mockNavigate.mockReset();
  }
});
