import React from "react";
import { act } from "react";
import { byTestId, mount } from "../today/testDom";
import FocusQuizPopup from "./FocusQuizPopup";

describe("FocusQuizPopup entry behavior", () => {
  let unmount;
  afterEach(() => {
    unmount?.();
    jest.useRealTimers();
  });

  test("stays closed on first visit until its explicit entry is activated", async () => {
    const mounted = await mount(<FocusQuizPopup user={null} />);
    unmount = mounted.unmount;
    jest.useFakeTimers();
    await act(async () => { jest.advanceTimersByTime(2500); });
    expect(byTestId("focus-quiz-dialog", mounted.host)).toBeNull();

    await act(async () => { byTestId("focus-quiz-reopen", mounted.host).click(); });
    expect(byTestId("focus-quiz-dialog", document.body)).not.toBeNull();
  });
});
