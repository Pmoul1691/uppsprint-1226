import React, { act } from "react";
import {createRoot} from "react-dom/client";
import FultonGraceMembers from "./FultonGraceMembers";
import {authFetch} from "@/lib/queryClient";

jest.mock("@/lib/queryClient", () => ({authFetch: jest.fn()}));
jest.mock("@/lib/undoableAction", () => ({deferWithUndo: jest.fn()}));
const {deferWithUndo} = require("@/lib/undoableAction");

test("Leadership can change roles, remove and restore; owner controls stay locked", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const person = {user_id: "agent", name: "Agent", email: "agent@fultongrace.com", role: "member", status: "active"};
  const owner = {user_id: "owner", name: "Peter", email: "peter@1691inc.com", role: "admin", status: "active", owner: true};
  authFetch.mockImplementation(async (path, options) => {
    if (options?.method === "PATCH") { Object.assign(person, JSON.parse(options.body)); return {ok: true}; }
    if (path.endsWith("/members")) return {members: [{...person}, owner]};
    return {active_agents: person.role === "member" && person.status === "active" ? 1 : 0, label: "1 of 50 seats", over_limit: false};
  });
  deferWithUndo.mockResolvedValueOnce(false).mockResolvedValue(true);
  const host = document.createElement("div"); document.body.appendChild(host);
  const root = createRoot(host); const changed = jest.fn();
  try {
    await act(async () => root.render(<FultonGraceMembers organizationId="partner_org_fulton_grace" onChanged={changed} />));
    expect(host.querySelector("details")).toBeNull();
    const role = host.querySelector('select[aria-label="Role for Agent"]');
    expect(host.querySelector('select[aria-label="Role for Peter"]').disabled).toBe(true);
    await act(async () => { role.value = "mentor"; role.dispatchEvent(new Event("change", {bubbles: true})); });
    expect(authFetch).toHaveBeenCalledWith("/api/partner-organizations/partner_org_fulton_grace/members/agent", {
      method: "PATCH", body: JSON.stringify({role: "mentor"}),
    });
    expect(host.querySelector('select[aria-label="Role for Agent"]').value).toBe("mentor");
    // Undo inside the undo window keeps access, with no confirmation pop-up.
    await act(async () => [...host.querySelectorAll("button")].find(x => x.textContent === "Remove").click());
    expect(host.textContent).not.toContain("Access removed");
    await act(async () => [...host.querySelectorAll("button")].find(x => x.textContent === "Remove").click());
    expect(deferWithUndo).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("Access removed");
    await act(async () => [...host.querySelectorAll("button")].find(x => x.textContent === "Restore access").click());
    expect(host.textContent).not.toContain("Access removed");
    expect(changed).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount()); host.remove(); authFetch.mockReset();
  }
});
