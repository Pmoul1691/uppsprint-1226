import React, { act } from "react";
import { createRoot } from "react-dom/client";
import RoomJoinPage from "./RoomJoinPage";

const mockSearch = { value: "" };
jest.mock("react-router-dom", () => ({
  useParams: () => ({ roomId: "fg-private-1" }),
  useSearchParams: () => [new URLSearchParams(mockSearch.value)],
  useNavigate: () => jest.fn(),
}));
jest.mock("@livekit/components-react", () => ({
  LiveKitRoom: ({ children }) => children,
  RoomAudioRenderer: () => null,
}));
jest.mock("@livekit/components-styles", () => ({}));
jest.mock("@/lib/fultonGraceHost", () => ({ isFultonGraceHost: () => false }));
jest.mock("./SprintRoomModal", () => ({ RoomChrome: ({ inviteUrl, memberOnlyRoom }) =>
  <div data-testid="joined-room-chrome" data-invite-url={inviteUrl} data-member-only={String(memberOnlyRoom)} /> }));
jest.mock("./sprintRoom/RoomPipController", () => ({ RoomPipController: ({ children }) => children }));
jest.mock("./sprintRoom/RoomControlsProvider", () => ({ RoomControlsProvider: ({ children }) => children }));
jest.mock("./sprintRoom/RoomRealtimeProvider", () => ({ RoomRealtimeProvider: ({ children }) => children }));
jest.mock("@/contexts/SprintRoomContext", () => ({
  useSprintRoom: () => ({
    registerExternalRoom: jest.fn(),
    minimizeExternalRoom: jest.fn(),
    leaveExternalRoom: jest.fn(),
    endExternalRoom: jest.fn(),
  }),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  mockSearch.value = "";
  document.body.innerHTML = "";
  localStorage.clear();
  jest.restoreAllMocks();
});

test("Fulton Grace organization room suppresses public copy and guest-email actions", async () => {
  localStorage.removeItem("ultradia-token");
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      id: "fg-private-1",
      name: "Agent work session",
      organization_id: "partner_org_fulton_grace",
      instant: true,
      participant_count: 0,
    }),
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<RoomJoinPage user={null} />));
  await act(async () => Promise.resolve());

  expect(host.querySelector('[data-testid="room-join-fg-sign-in"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="room-join-copy-link"]')).toBeNull();
  expect(host.querySelector('[data-testid="room-join-copy-link-guest"]')).toBeNull();
  expect(host.querySelector('[data-testid="room-join-guest-email"]')).toBeNull();
  expect(host.querySelector('[data-testid="room-join-about"]')).toBeNull();
  expect(host.textContent).not.toMatch(/anyone with the link|no signup required/i);
  await act(async () => root.unmount());
});

test.each([true, false])("joined video view derives its own organization scope: %s", async (fulton) => {
  localStorage.setItem("ultradia-token", "test-session");
  const org = fulton ? { organization_id: "partner_org_fulton_grace" } : {};
  global.fetch = jest.fn().mockImplementation(async (url) => ({
    ok: true,
    json: async () => String(url).endsWith("/join") ? {
      ...org, token: "test-video", server_url: "wss://video.example.test", timed: false,
      scheduled_room_id: "fg-private-1", room_name: "Test room", room_meta: { name: "Test room" },
    } : { ...org, id: "fg-private-1", name: "Test room", instant: true, participant_count: 0 },
  }));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<RoomJoinPage user={{
    user_id: "member", subscription_tier: "pro", subscription_status: "active",
  }} />));
  await act(async () => host.querySelector('[data-testid="room-join-authed-btn"]').click());
  const chrome = host.querySelector('[data-testid="joined-room-chrome"]');
  expect(chrome).not.toBeNull();
  expect(chrome.dataset.memberOnly).toBe(String(fulton));
  if (fulton) expect(chrome.dataset.inviteUrl).toBe("");
  else expect(chrome.dataset.inviteUrl).toContain("http");
  await act(async () => root.unmount());
});

test("a Room card link with enter=1 joins a live room without a second click", async () => {
  mockSearch.value = "enter=1";
  localStorage.setItem("ultradia-token", "test-session");
  global.fetch = jest.fn().mockImplementation(async (url) => ({
    ok: true,
    json: async () => String(url).endsWith("/join") ? {
      token: "test-video", server_url: "wss://video.example.test", timed: false,
      scheduled_room_id: "fg-private-1", room_name: "Test room", room_meta: { name: "Test room" },
    } : { id: "fg-private-1", name: "Test room", instant: true, participant_count: 0 },
  }));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<RoomJoinPage user={{
    user_id: "member", subscription_tier: "pro", subscription_status: "active",
  }} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(global.fetch.mock.calls.filter(([url]) => String(url).endsWith("/join"))).toHaveLength(1);
  expect(host.querySelector('[data-testid="joined-room-chrome"]')).not.toBeNull();
  await act(async () => root.unmount());
});

test("a private Room lookup carries the member's session so the creator and invitees can open it", async () => {
  localStorage.setItem("ultradia-token", "test-session");
  global.fetch = jest.fn().mockImplementation(async () => ({
    ok: true,
    json: async () => ({ id: "fg-private-1", name: "Private room", privacy: "private", instant: true, participant_count: 0 }),
  }));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<RoomJoinPage user={{ user_id: "member", subscription_tier: "pro", subscription_status: "active" }} />));
  await act(async () => Promise.resolve());
  const [url, options] = global.fetch.mock.calls[0];
  expect(String(url)).toContain("/api/scheduled-rooms/public/fg-private-1");
  expect(options.headers.Authorization).toBe("Bearer test-session");
  expect(host.querySelector('[data-testid="room-join-authed-btn"]')).not.toBeNull();
  await act(async () => root.unmount());
});

test("a signed-out visitor to a private Room is asked to sign in, not told it is missing", async () => {
  global.fetch = jest.fn().mockImplementation(async (url) => ({
    ok: false, status: 404,
    json: async () => ({ detail: String(url).includes("/referral/") ? "Invalid referral code" : "Room not found" }),
  }));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<RoomJoinPage user={null} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.querySelector('[data-testid="room-join-sign-in-required"]')).not.toBeNull();
  await act(async () => root.unmount());
});
