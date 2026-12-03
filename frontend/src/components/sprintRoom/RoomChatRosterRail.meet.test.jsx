import React, { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { RoomChatRosterRail } from "./RoomChatRosterRail";

jest.mock("./RoomRealtimeProvider", () => ({ useRoomRealtime: () => ({ unread: 2 }) }));
jest.mock("./RoomChatPanel", () => ({ RoomChatPanel: () => <div data-chat>Chat</div> }));
jest.mock("./ParticipantRosterPanel", () => ({ ParticipantRosterPanel: () => <div data-people>People</div> }));

test("Meet work remains mounted while hidden; closed chat and people never mount", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  let mounts = 0;
  function Work() {
    useEffect(() => { mounts++; }, []);
    return <input aria-label="Draft" defaultValue="" />;
  }
  const render = (open, tab) => act(async () => root.render(<RoomChatRosterRail
    open={open} tab={tab} setTab={() => {}} onClose={() => {}} meetLayout
    showWorkTab workContent={<Work />}
  />));
  try {
    await render(false, "chat");
    expect(host.querySelector("aside").style.display).toBe("none");
    expect(host.querySelector("[data-chat]")).toBeNull();
    host.querySelector("input").value = "Keep this draft";
    await render(true, "work");
    expect(host.querySelector("input").value).toBe("Keep this draft");
    await render(true, "chat");
    expect(host.querySelector("[data-chat]")).toBeTruthy();
    await render(false, "chat");
    expect(host.querySelector("[data-chat]")).toBeNull();
    expect(host.querySelector("[data-people]")).toBeNull();
    expect(mounts).toBe(1);
  } finally { act(() => root.unmount()); host.remove(); }
});
