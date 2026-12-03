import React, { act } from "react";
import { createRoot } from "react-dom/client";
import FultonGraceRooms, { FultonGraceJoinButton } from "./FultonGraceRooms";

jest.mock("react-router-dom", () => ({ useNavigate: () => jest.fn() }));
const mockOpenLiveRoom = jest.fn();
jest.mock("@/contexts/SprintRoomContext", () => ({ useSprintRoom: () => ({ openLiveRoom: mockOpenLiveRoom }) }));

global.IS_REACT_ACT_ENVIRONMENT = true;

const response = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const setInputValue = async (host, testId, value) => {
  const input = host.querySelector(`[data-testid="${testId}"]`);
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
};
const mount = async (fetchMock) => {
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = fetchMock;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<FultonGraceRooms forceRestricted user={{ user_id: "agent-1" }} />));
  await act(async () => Promise.resolve());
  return { host, root };
};

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  jest.restoreAllMocks();
});

test("restricted non-members see no Fulton Grace room listings", async () => {
  const fetchMock = jest.fn().mockResolvedValue(response({
    restricted: true, is_member: false, can_manage: false,
    rooms: [{ id: "secret", name: "Leadership room", kind: "private" }], members: [],
  }));
  const { host, root } = await mount(fetchMock);
  expect(host.querySelector('[data-testid="fulton-grace-rooms"]')).not.toBeNull();
  expect(host.textContent).toContain("Fulton Grace membership is required");
  expect(host.textContent).not.toContain("Leadership room");
  expect(host.querySelector('[data-testid="fg-focus-room"]')).toBeNull();
  await act(async () => root.unmount());
});

test("private room creation sends member IDs and no public invite details", async () => {
  const fetchMock = jest.fn()
    .mockResolvedValueOnce(response({
      restricted: true, is_member: true, can_manage: false, rooms: [],
      members: [{ user_id: 27, name: "Riley Agent" }],
    }))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({
      restricted: true, is_member: true, can_manage: false, rooms: [], members: [{ user_id: 27, name: "Riley Agent" }],
    }));
  const { host, root } = await mount(fetchMock);
  await act(async () => host.querySelector('[data-testid="button-create-fg-private"]').click());
  await act(async () => host.querySelector('[data-testid="input-fg-room-type-private"]').click());
  await setInputValue(host, "input-fg-room-name", "Weekly pipeline");
  await act(async () => {
    host.querySelector('[data-testid="input-fg-invite-27"]').click();
  });
  await act(async () => host.querySelector('[data-testid="form-fg-room"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const post = fetchMock.mock.calls.find(([, options]) => options?.method === "POST");
  expect(post).toBeDefined();
  expect(JSON.parse(post[1].body)).toEqual({
    name: "Weekly pipeline",
    kind: "private",
    duration_minutes: 90,
    weekly: false,
    invited_user_ids: ["27"],
  });
  expect(post[1].body).not.toContain("@");
  await act(async () => root.unmount());
});

test("private rooms can be scheduled and send date, time, and weekly recurrence", async () => {
  const context = { restricted: true, is_member: true, can_manage: false, rooms: [], members: [] };
  const fetchMock = jest.fn()
    .mockResolvedValueOnce(response(context))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response(context));
  const { host, root } = await mount(fetchMock);
  await act(async () => host.querySelector('[data-testid="button-create-fg-private"]').click());
  await act(async () => host.querySelector('[data-testid="input-fg-room-type-private"]').click());
  await act(async () => host.querySelector('[data-testid="input-fg-room-scheduled"]').click());
  await setInputValue(host, "input-fg-room-name", "Thursday follow-up");
  await setInputValue(host, "input-fg-room-date", "2027-04-08");
  await setInputValue(host, "input-fg-room-time", "13:45");
  await act(async () => host.querySelector('[data-testid="input-fg-room-weekly"]').click());
  await act(async () => host.querySelector('[data-testid="form-fg-room"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const post = fetchMock.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(post[1].body)).toEqual({
    name: "Thursday follow-up",
    kind: "private",
    start_date: "2027-04-08",
    start_time: "13:45",
    duration_minutes: 90,
    weekly: true,
    invited_user_ids: [],
  });
  await act(async () => root.unmount());
});

test("Office Hours duration is editable and an existing duration is preserved on edit", async () => {
  const officeRoom = {
    id: "hours-75", name: "Leadership office hours", kind: "office_hours",
    owner_user_id: "agent-1", can_edit: true, instant: false,
    recurrence: { kind: "weekly", first_date: "2027-04-08", start_local_time: "13:45", timezone: "America/Chicago", duration_minutes: 75, days_of_week: [] },
    next_occurrences: ["2027-04-08T18:45:00Z"], invited_user_ids: [],
  };
  const base = { restricted: true, is_member: true, can_manage: true, members: [] };
  const fetchMock = jest.fn()
    .mockResolvedValueOnce(response({ ...base, rooms: [] }))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ ...base, rooms: [officeRoom] }))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ ...base, rooms: [officeRoom] }));
  const { host, root } = await mount(fetchMock);
  await act(async () => host.querySelector('[data-testid="button-add-fg-office-hours"]').click());
  await setInputValue(host, "input-fg-room-duration", "105");
  await act(async () => host.querySelector('[data-testid="form-fg-room"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const post = fetchMock.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(post[1].body).duration_minutes).toBe(105);

  await act(async () => host.querySelector('[data-testid="button-edit-fg-room-hours-75"]').click());
  expect(host.querySelector('[data-testid="input-fg-room-duration"]').value).toBe("75");
  await act(async () => host.querySelector('[data-testid="form-fg-room"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const put = fetchMock.mock.calls.find(([, options]) => options?.method === "PUT");
  expect(JSON.parse(put[1].body)).toMatchObject({
    name: "Leadership office hours",
    kind: "office_hours",
    start_date: "2027-04-08",
    start_time: "13:45",
    duration_minutes: 75,
    weekly: true,
    invited_user_ids: [],
  });
  await act(async () => root.unmount());
});

test("Fulton Grace join action opens only the named always-open room", async () => {
  localStorage.setItem("ultradia-token", "test-token");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<FultonGraceJoinButton />));
  await act(async () => Promise.resolve());
  await act(async () => host.querySelector('[data-testid="button-join-fulton-grace-room"]').click());
  expect(mockOpenLiveRoom).toHaveBeenCalledWith({
    key: "fulton-grace",
    name: "Fulton Grace Focus",
    mode: "freeform",
  });
  await act(async () => root.unmount());
  mockOpenLiveRoom.mockReset();
});

test("creating a room asks Private or Team first and a Team room sends no invite list", async () => {
  const context = { restricted: true, is_member: true, can_manage: false, rooms: [], members: [{ user_id: 27, name: "Riley Agent" }] };
  const fetchMock = jest.fn()
    .mockResolvedValueOnce(response(context))
    .mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response(context));
  const { host, root } = await mount(fetchMock);
  await act(async () => host.querySelector('[data-testid="button-create-fg-private"]').click());
  expect(host.textContent).toContain("Private or Team?");
  expect(host.querySelector('[data-testid="input-fg-room-name"]')).toBeNull();
  expect(host.querySelector('[data-testid="button-save-fg-room"]').disabled).toBe(true);
  await act(async () => host.querySelector('[data-testid="input-fg-room-type-team"]').click());
  expect(host.querySelector('[data-testid="input-fg-invite-27"]')).toBeNull();
  await setInputValue(host, "input-fg-room-name", "Listing prep");
  await act(async () => host.querySelector('[data-testid="form-fg-room"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  const post = fetchMock.mock.calls.find(([, options]) => options?.method === "POST");
  expect(JSON.parse(post[1].body)).toEqual({
    name: "Listing prep", kind: "team", duration_minutes: 90, weekly: false, invited_user_ids: [],
  });
  await act(async () => root.unmount());
});

test("office hours show plain times and can only be joined while open", async () => {
  const hours = (id, openNow) => ({
    id, name: "Pete's Office Hours", kind: "office_hours", owner_user_id: "leader", instant: false,
    schedule_label: "Mondays and Wednesdays, 8:30–9:30 AM Central", open_now: openNow,
    recurrence: { kind: "weekly", days_of_week: [0, 2], start_local_time: "08:30", duration_minutes: 60, first_date: "2026-11-23", timezone: "America/Chicago" },
    next_occurrences: ["2026-11-30T14:30:00Z"], invited_user_ids: [],
  });
  const context = { restricted: true, is_member: true, can_manage: false, members: [],
    rooms: [hours("closed", false), { ...hours("open", true), id: "open" },
      { id: "team-1", name: "Listing prep", kind: "team", owner_user_id: "agent-2", instant: true, open_now: true, next_occurrences: [] }] };
  const { host, root } = await mount(jest.fn().mockResolvedValue(response(context)));
  expect(host.querySelector('[data-testid="fg-focus-room"]').textContent).toContain("Open 24 hours");
  expect(host.querySelector('[data-testid="fg-room-schedule-closed"]').textContent).toBe("Mondays and Wednesdays, 8:30–9:30 AM Central");
  expect(host.querySelector('[data-testid="button-join-fg-scheduled-closed"]').disabled).toBe(true);
  expect(host.querySelector('[data-testid="button-join-fg-scheduled-open"]').disabled).toBe(false);
  expect(host.querySelector('[data-testid="button-join-fg-scheduled-open"]').textContent).toBe("Join now");
  expect(host.querySelector('[data-testid="fg-your-rooms"]').textContent).toContain("Team");
  await act(async () => root.unmount());
});
