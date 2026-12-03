import React, { act } from "react";
import { createRoot } from "react-dom/client";

let mockParticipants = [];
let mockControls;
let mockRealtime;

jest.mock("@livekit/components-react", () => ({
  useParticipants: () => mockParticipants,
  useLocalParticipant: () => ({ localParticipant: { metadata: "{}", setMetadata: jest.fn() } }),
  useTracks: () => [],
  VideoTrack: () => null,
}));
jest.mock("livekit-client", () => ({ Track: { Source: { Camera: "camera" } } }));
jest.mock("./RoomControlsProvider", () => ({ useRoomControls: () => mockControls }));
jest.mock("./RoomRealtimeProvider", () => ({ useRoomRealtime: () => mockRealtime }));
jest.mock("./roomPipContext", () => ({ useRoomPip: () => null }));
jest.mock("./roomShared", () => ({
  parseMeta: () => ({}),
  useActiveSpeakerIdentities: () => [],
  useRecordingNotice: () => ({ recording: false, reporting: false }),
  useBackgroundBlur: () => ({ supported: false }),
  useRoomTick: () => {},
}));
jest.mock("./roomStyles", () => ({
  CONTROL_BTN: "control-icon",
  CONTROL_BTN_ACTIVE: "control-icon-active",
  CONTROL_PILL_BASE: "control-pill",
  CONTROL_PILL_ON: "control-on",
  CONTROL_PILL_OFF: "control-off",
  phaseVisuals: () => ({ hasTimer: false, chip: "", dot: "", label: "Open", glow: "", bar: "" }),
  usePhaseProgress: () => ({ label: null }),
}));
jest.mock("./ScreenSharePresenter", () => ({ ScreenSharePresenter: () => null }));
jest.mock("./ParticipantGrid", () => ({ ParticipantGrid: () => null }));
jest.mock("./SpeakerView", () => ({ SpeakerView: () => null }));
jest.mock("./WorkingOnPanel", () => ({ WorkingOnPanel: () => null }));
jest.mock("./ObjectivesSidebar", () => ({ ObjectivesSidebar: () => null }));
jest.mock("./ReactionsOverlay", () => ({ ReactionsOverlay: () => null }));
jest.mock("./RoomChatRosterRail", () => ({
  RoomChatRosterRail: ({ open, tab }) => jest.requireActual("react").createElement("div", {
    "data-testid": "mock-room-rail",
    "data-open": String(open),
    "data-tab": tab,
  }),
}));
jest.mock("./ParticipantTile", () => ({ avatarColor: () => "#998877" }));
jest.mock("./ReactionControls", () => ({ ReactionControls: () => null }));
jest.mock("./RecordingControls", () => ({ RecordingControls: () => null }));
jest.mock("./DeviceSettingsPopover", () => ({
  DeviceSettingsPopover: ({ buttonClass }) => jest.requireActual("react").createElement("button", {
    "data-testid": "sprint-room-settings-btn",
    className: buttonClass,
    type: "button",
  }, "Settings"),
}));
jest.mock("./RoomInviteButton", () => ({
  RoomInviteButton: ({ variant, inviteUrl }) => inviteUrl ? jest.requireActual("react").createElement("button", {
      "data-testid": `mock-invite-${variant}`,
      type: "button",
    }, "Invite") : null,
}));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn(), dismiss: jest.fn() }) }));

import { RoomChrome } from "./RoomChrome";
import { FocusRoomLayer } from "./FocusRoomLayer";

const makeControls = () => ({
  micOn: false,
  camOn: true,
  onBreak: false,
  sharing: false,
  handRaised: false,
  canShare: false,
  toggleMic: jest.fn(),
  toggleCamera: jest.fn(),
  toggleBreak: jest.fn(),
  toggleScreenShare: jest.fn(),
  toggleHand: jest.fn(),
});

const mount = async (element) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { container, root };
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mockParticipants = [{ identity: "self", isLocal: true, metadata: "{}", isMicrophoneEnabled: false }];
  mockControls = makeControls();
  mockRealtime = { unread: 2 };
});

afterEach(() => {
  document.body.innerHTML = "";
  jest.clearAllMocks();
});

test.each([
  ["solo", 1],
  ["group", 3],
])("full room exposes the same bottom controls in %s mode", async (_mode, size) => {
  mockControls.canShare = true;
  mockParticipants = Array.from({ length: size }, (_, index) => ({
    identity: `person-${index}`,
    isLocal: index === 0,
    metadata: "{}",
    isMicrophoneEnabled: false,
  }));
  const onLeave = jest.fn();
  const { container, root } = await mount(
    <RoomChrome phase="open" media="video" onLeave={onLeave} inviteUrl="https://room.test/invite" />,
  );
  const toolbar = container.querySelector('[data-testid="sprint-room-control-bar"]');
  expect(toolbar).toBeTruthy();
  [
    "sprint-room-mic-btn",
    "sprint-room-camera-btn",
    "sprint-room-break-btn",
    "sprint-room-edit-commitments-btn",
    "sprint-room-hand-btn",
    "sprint-room-view-toggle",
    "sprint-room-people-btn",
    "sprint-room-chat-btn",
    "sprint-room-settings-btn",
    "sprint-room-screenshare-btn",
    "sprint-room-leave-btn",
    "mock-invite-compact",
  ].forEach((testId) => {
    if (!toolbar.querySelector(`[data-testid="${testId}"]`)) throw new Error(`Missing toolbar action: ${testId}`);
  });
  expect(toolbar.querySelector('[data-testid="sprint-room-screenshare-btn"]').disabled).toBe(false);
  expect(container.querySelector('[data-testid="sprint-room-more-btn"]')).toBeNull();
  await act(async () => root.unmount());
});

test("member-only Fulton Grace room shows no public invite or share wording", async () => {
  mockParticipants = [{ identity: "self", isLocal: true, metadata: "{}", isMicrophoneEnabled: false }];
  const { container, root } = await mount(
    <RoomChrome phase="open" media="audio" onLeave={jest.fn()} inviteUrl="" memberOnlyRoom />,
  );
  const waiting = container.querySelector('[data-testid="sprint-room-waiting"]');
  expect(waiting.textContent).toContain("Waiting for Fulton Grace members");
  expect(waiting.textContent).toContain("This room is for Fulton Grace members.");
  expect(waiting.textContent).not.toMatch(/share the invite|no signup|anyone with the link/i);
  expect(container.querySelector('[data-testid="sprint-room-solo-invite-link"]')).toBeNull();
  expect(container.querySelector('[data-testid="sprint-room-solo-copy-btn"]')).toBeNull();
  expect(container.querySelector('[data-testid="mock-invite-hero"]')).toBeNull();
  expect(container.querySelector('[data-testid="mock-invite-compact"]')).toBeNull();
  await act(async () => root.unmount());
});

test("embedded toolbar keeps focus sharing disabled and wires available actions", async () => {
  const onOpenStage = jest.fn();
  const onLeave = jest.fn();
  const { container, root } = await mount(
    <FocusRoomLayer
      phase="focus"
      media="video"
      roomKind="sprint"
      inviteUrl="https://room.test/invite"
      onOpenStage={onOpenStage}
      onLeave={onLeave}
    />,
  );
  const toolbar = container.querySelector('[data-testid="focus-room-control-bar"]');
  expect(toolbar).toBeTruthy();
  const share = toolbar.querySelector('[data-testid="focus-room-screenshare"]');
  expect(share.disabled).toBe(true);
  expect(share.title).toMatch(/unavailable during focus/i);
  expect(toolbar.querySelector('[data-testid="focus-room-camera"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="focus-room-break"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="focus-room-hand"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="focus-room-people"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="focus-room-layout"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="focus-room-commitments"]')).toBeTruthy();
  expect(toolbar.querySelector('[data-testid="mock-invite-light"]')).toBeTruthy();
  expect(toolbar.className).toMatch(/flex-wrap/);
  expect(toolbar.getAttribute("role")).toBe("group");
  expect(toolbar.getAttribute("aria-label")).toBe("Meeting controls");

  await act(async () => toolbar.querySelector('[data-testid="focus-room-mic"]').click());
  expect(mockControls.toggleMic).toHaveBeenCalledTimes(1);
  await act(async () => toolbar.querySelector('[data-testid="focus-room-chat"]').click());
  expect(onOpenStage).toHaveBeenLastCalledWith("chat");
  await act(async () => toolbar.querySelector('[data-testid="focus-room-people"]').click());
  expect(onOpenStage).toHaveBeenLastCalledWith("people");
  await act(async () => toolbar.querySelector('[data-testid="focus-room-commitments"]').click());
  expect(onOpenStage).toHaveBeenLastCalledWith("commitments");
  await act(async () => toolbar.querySelector('[data-testid="focus-room-layout"]').click());
  expect(onOpenStage).toHaveBeenLastCalledWith("layout");
  await act(async () => toolbar.querySelector('[data-testid="focus-room-leave"]').click());
  expect(onLeave).not.toHaveBeenCalled();
  await act(async () => toolbar.querySelector('[data-testid="focus-room-leave"]').click());
  expect(onLeave).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

test.each(["chat", "people", "commitments", "layout"])(
  "full room consumes the %s stage handoff exactly once",
  async (action) => {
    const onActionHandled = jest.fn();
    const { container, root } = await mount(
      <RoomChrome
        phase="open"
        media="video"
        initialAction={action}
        onActionHandled={onActionHandled}
        onLeave={jest.fn()}
      />,
    );
    expect(onActionHandled).toHaveBeenCalledTimes(1);
    if (action === "chat" || action === "people") {
      const rail = container.querySelector('[data-testid="mock-room-rail"]');
      expect(rail.dataset.open).toBe("true");
      expect(rail.dataset.tab).toBe(action);
    } else if (action === "commitments") {
      expect(container.querySelector('[data-testid="commitments-editor"]')).toBeTruthy();
    } else {
      expect(container.querySelector('[data-testid="sprint-room-view-toggle"]').getAttribute("aria-pressed")).toBe("true");
    }
    await act(async () => root.unmount());
  },
);

test("embedded screen share uses the existing room control only in an allowed phase", async () => {
  mockControls.canShare = true;
  const { container, root } = await mount(
    <FocusRoomLayer phase="break" media="audio" roomKind="sprint" onOpenStage={jest.fn()} onLeave={jest.fn()} />,
  );
  const share = container.querySelector('[data-testid="focus-room-screenshare"]');
  expect(share.disabled).toBe(false);
  await act(async () => share.click());
  expect(mockControls.toggleScreenShare).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-testid="focus-room-camera"]')).toBeTruthy();
  await act(async () => root.unmount());
});

test.each(["full", "embedded"])("%s room keeps a working camera button after a camera-off join", async (view) => {
  mockControls.camOn = false;
  const element = view === "full"
    ? <RoomChrome phase="open" media="audio" onLeave={jest.fn()} />
    : <FocusRoomLayer phase="open" media="audio" roomKind="live" onLeave={jest.fn()} />;
  const { container, root } = await mount(element);
  const camera = container.querySelector('[aria-label="Turn camera on"]');
  expect(camera).toBeTruthy();
  expect(camera.getAttribute("aria-pressed")).toBe("false");
  expect(mockControls.toggleCamera).not.toHaveBeenCalled();
  await act(async () => camera.click());
  expect(mockControls.toggleCamera).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});
