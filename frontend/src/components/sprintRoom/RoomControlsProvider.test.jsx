import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { RoomControlsProvider, useRoomControls } from "./RoomControlsProvider";

let mockParticipant;
let mockConnectionState = "connected";
jest.mock("@livekit/components-react", () => ({
  useLocalParticipant: () => ({ localParticipant: mockParticipant }),
  useConnectionState: () => mockConnectionState,
}));
jest.mock("livekit-client", () => ({
  ConnectionState: { Connected: "connected" },
  ParticipantEvent: {
    LocalTrackPublished: "published",
    LocalTrackUnpublished: "unpublished",
    TrackMuted: "muted",
    TrackUnmuted: "unmuted",
  },
}));
jest.mock("./roomShared", () => ({
  isHandRaised: () => false,
  setLocalHandRaised: jest.fn(),
}));

beforeEach(() => { mockConnectionState = "connected"; });

test("camera-off join never enables capture automatically and can toggle video with track-state sync", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const listeners = new Map();
  mockParticipant = {
    isCameraEnabled: false,
    setMicrophoneEnabled: jest.fn().mockResolvedValue(undefined),
    setCameraEnabled: jest.fn(async (enabled) => { mockParticipant.isCameraEnabled = enabled; }),
    on: jest.fn((event, listener) => listeners.set(event, listener)),
    off: jest.fn(),
  };
  let controls;
  function Probe() {
    controls = useRoomControls();
    return <span>{controls.camOn ? "on" : "off"}</span>;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(
    <RoomControlsProvider phase="open" media="audio"><Probe /></RoomControlsProvider>,
  ));
  expect(container.textContent).toBe("off");
  expect(mockParticipant.setCameraEnabled).not.toHaveBeenCalled();
  await act(async () => controls.toggleCamera());
  expect(mockParticipant.setCameraEnabled).toHaveBeenLastCalledWith(true);
  expect(container.textContent).toBe("on");
  mockParticipant.isCameraEnabled = false;
  await act(async () => listeners.get("muted")());
  expect(container.textContent).toBe("off");
  await act(async () => controls.toggleCamera());
  await act(async () => controls.toggleCamera());
  expect(mockParticipant.setCameraEnabled).toHaveBeenLastCalledWith(false);
  expect(container.textContent).toBe("off");
  await act(async () => root.unmount());
  expect(mockParticipant.off).toHaveBeenCalledTimes(4);
});

test("camera and mic wait for join defaults before accepting manual capture", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mockConnectionState = "connecting";
  mockParticipant = {
    isCameraEnabled: false,
    setMicrophoneEnabled: jest.fn().mockResolvedValue(undefined),
    setCameraEnabled: jest.fn().mockResolvedValue(undefined),
    on: jest.fn(), off: jest.fn(),
  };
  let controls;
  function Probe() { controls = useRoomControls(); return null; }
  const root = createRoot(document.createElement("div"));
  const render = () => root.render(
    <RoomControlsProvider phase="open" media="audio"><Probe /></RoomControlsProvider>,
  );
  await act(async () => render());
  mockParticipant.setMicrophoneEnabled.mockClear();
  expect(controls.mediaReady).toBe(false);
  await act(async () => { await controls.toggleCamera(); await controls.toggleMic(); });
  expect(mockParticipant.setCameraEnabled).not.toHaveBeenCalled();
  expect(mockParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
  mockConnectionState = "connected";
  await act(async () => render());
  expect(controls.mediaReady).toBe(true);
  await act(async () => controls.toggleCamera());
  expect(mockParticipant.setCameraEnabled).toHaveBeenCalledWith(true);
  // A resolved request is not evidence that a camera track is still enabled.
  expect(controls.camOn).toBe(false);
  await act(async () => root.unmount());
});
