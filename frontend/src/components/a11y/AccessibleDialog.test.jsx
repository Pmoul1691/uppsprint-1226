import React, { useState } from "react";
import { fire, flush, mount, byTestId, click, waitUntil } from "../today/testDom";
import AccessibleDialog from "./AccessibleDialog";

function DialogFixture() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="dialog-trigger" onClick={() => setOpen(true)}>Open dialog</button>
      <AccessibleDialog
        open={open}
        onOpenChange={setOpen}
        title="Sample settings"
        description="Dialog keyboard behavior test."
        overlayClassName="dialog-overlay"
        className="dialog-content"
        testId="sample-dialog"
      >
        <button type="button" data-testid="dialog-first">First action</button>
        <button type="button" data-testid="dialog-last">Last action</button>
      </AccessibleDialog>
    </>
  );
}

describe("AccessibleDialog", () => {
  let unmount;
  afterEach(() => unmount?.());

  test("dismisses real outside pointer gestures, not a release after an inside press", async () => {
    const mounted = await mount(<DialogFixture />);
    unmount = mounted.unmount;
    await click(byTestId("dialog-trigger", mounted.host));
    const overlay = byTestId("sample-dialog-overlay", mounted.host);
    await fire(byTestId("dialog-first", mounted.host), "pointerdown");
    await click(overlay);
    expect(byTestId("sample-dialog", mounted.host)).not.toBeNull();
    await fire(overlay, "pointerdown");
    await waitUntil(() => expect(byTestId("sample-dialog", mounted.host)).toBeNull());
  });

  test("has a name, contains Tab focus, dismisses on Escape and returns focus", async () => {
    const mounted = await mount(<DialogFixture />);
    unmount = mounted.unmount;
    const trigger = byTestId("dialog-trigger", mounted.host);
    trigger.focus();
    await click(trigger);

    const dialog = byTestId("sample-dialog", mounted.host);
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(byTestId("sample-dialog-overlay", mounted.host).contains(dialog)).toBe(true);

    const first = byTestId("dialog-first", mounted.host);
    const last = byTestId("dialog-last", mounted.host);
    last.focus();
    await fire(last, "keydown", { key: "Tab" });
    expect(document.activeElement).toBe(first);

    await fire(first, "keydown", { key: "Escape" });
    await flush();
    expect(byTestId("sample-dialog", mounted.host)).toBeNull();
    await waitUntil(() => expect(document.activeElement).toBe(trigger));
    expect(document.activeElement).toBe(trigger);
  });
});
