import React, { act } from "react";
import { createRoot } from "react-dom/client";

let mockRecorder;

jest.mock("./RoomRealtimeProvider", () => ({
  useRoomRealtime: () => ({ recorder: mockRecorder }),
}));
jest.mock("./roomShared", () => ({
  useIsAnyoneRecording: () => false,
}));

import { RecordingControls } from "./RecordingControls";

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  mockRecorder = {
    enabled: true,
    configured: true,
    status: "idle",
    reporting: {
      eligible: true,
      group_id: "group_a",
      group_name: "Group A",
      organization_name: "Acme",
      groups: [{ group_id: "group_a", name: "Group A" }],
    },
    reportable: false,
    start: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn(),
    dismiss: jest.fn(),
  };
});

afterEach(() => {
  document.body.innerHTML = "";
  jest.clearAllMocks();
});

const renderControls = async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<RecordingControls buttonClass="record" />);
  });
  await act(async () => {
    container
      .querySelector('[data-testid="sprint-room-recording-start-btn"]')
      .click();
  });
  return root;
};

test("the primary eligible action affirmatively starts private reports", async () => {
  const root = await renderControls();
  expect(
    document.body.querySelector('[data-testid="recording-reporting-notice"]')
  ).toBeTruthy();
  await act(async () => {
    document.body
      .querySelector('[data-testid="recording-consent-start-btn"]')
      .click();
  });
  expect(mockRecorder.start).toHaveBeenCalledWith({
    reportingRequested: true,
    reportGroupId: "group_a",
  });
  await act(async () => root.unmount());
});

test("the separate recap-only action never requests reports", async () => {
  const root = await renderControls();
  await act(async () => {
    document.body
      .querySelector('[data-testid="recording-consent-recap-only-btn"]')
      .click();
  });
  expect(mockRecorder.start).toHaveBeenCalledWith({
    reportingRequested: false,
    reportGroupId: "group_a",
  });
  await act(async () => root.unmount());
});