import React, { act } from "react";
import { createRoot } from "react-dom/client";

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });
jest.mock("./UltradiaNav", () => () => null);
jest.mock("./UltradiaFooter", () => () => null);
jest.mock("../skeletons/PageSkeleton", () => () => <div>Loading</div>);

import TeamDashboardPage from "./TeamDashboardPage";

const jsonResponse = (body, ok = true, status = 200) => Promise.resolve({
  ok,
  status,
  json: () => Promise.resolve(body),
});

const team = {
  team_id: "team-1",
  team_name: "North Star",
  seat_count: 3,
  filled_seats: 2,
  open_seats: 1,
  billing_period: "monthly",
  stripe_subscription_status: "active",
  members: [
    {
      user_id: "owner-1",
      name: "Owner",
      email: "owner@example.com",
      is_admin: true,
      todays_commitments_completed: 0,
      todays_commitments_total: 0,
      todays_sprints_completed: 0,
      current_streak: 0,
    },
    {
      user_id: "member-1",
      name: "Maya",
      email: "maya@example.com",
      is_admin: false,
      todays_commitments_completed: 0,
      todays_commitments_total: 0,
      todays_sprints_completed: 0,
      current_streak: 0,
    },
  ],
  invites: [],
};

const hierarchy = {
  enabled: true,
  can_manage: true,
  organization_leader_user_ids: ["owner-1"],
  groups: [{
    group_id: "group-1",
    name: "Launch team",
    facilitator_user_ids: ["owner-1"],
    member_user_ids: ["owner-1", "member-1"],
  }],
};

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith("/api/teams/me/members")) return jsonResponse(team);
    if (url.endsWith("/api/teams/me/reporting-hierarchy") && options.method === "PUT") {
      return jsonResponse({ reporting_hierarchy: hierarchy });
    }
    if (url.endsWith("/api/teams/me/reporting-hierarchy")) {
      return jsonResponse({ reporting_hierarchy: hierarchy });
    }
    return jsonResponse({}, false, 404);
  });
});

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  jest.clearAllMocks();
});

test.each([
  ["monthly", "$10 / mo"],
  ["annual", "$120 / yr"],
])("seat expansion shows the 50-seat rate for %s billing", async (billingPeriod, rate) => {
  const previousFetch = global.fetch;
  global.fetch = jest.fn((url, options) => url.endsWith("/api/teams/me/members")
    ? jsonResponse({ ...team, seat_count: 49, billing_period: billingPeriod })
    : previousFetch(url, options));
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<TeamDashboardPage user={{ user_id: "owner-1" }} />));
  await flush();
  await flush();
  await act(async () => container.querySelector('[data-testid="team-header-add-seats-btn"]').click());
  expect(container.textContent).toContain(rate);
  expect(container.textContent).toContain("50+ member tier");
  await act(async () => root.unmount());
});

test("team owners can assign a group facilitator and save the reporting hierarchy", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<TeamDashboardPage user={{ user_id: "owner-1" }} />);
  });
  await flush();
  await flush();

  const facilitator = container.querySelector(
    '[data-testid="reporting-group-0-facilitator-member-1"]'
  );
  expect(facilitator).toBeTruthy();
  await act(async () => facilitator.click());
  await act(async () => container.querySelector('[data-testid="reporting-save"]').click());
  await flush();

  const putCall = global.fetch.mock.calls.find(([, options]) => options?.method === "PUT");
  const payload = JSON.parse(putCall[1].body);
  expect(payload.groups[0].facilitator_user_ids).toContain("member-1");
  expect(payload.groups[0].member_user_ids).toContain("member-1");
  expect(container.querySelector('[data-testid="reporting-leader-owner-1"]').disabled).toBe(true);
  await act(async () => root.unmount());
});

test("authorized team navigation opens the existing Today, Team and Results destinations", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<TeamDashboardPage user={{ user_id: "owner-1" }} />));
  await flush();
  const navigation = container.querySelector('nav[aria-label="Team workspace"]');
  expect(navigation).toBeTruthy();
  const buttons = [...navigation.querySelectorAll("button")];
  expect(buttons.map(button => button.textContent)).toEqual(["Today", "Team", "Results"]);
  expect(buttons[1].getAttribute("aria-current")).toBe("page");
  for (const [index, path] of ["/home", "/team", "/home?panel=progress"].entries()) {
    await act(async () => buttons[index].click());
    expect(mockNavigate).toHaveBeenLastCalledWith(path);
  }
  await act(async () => root.unmount());
});

test("a denied team request does not expose the team navigation or member table", async () => {
  global.fetch = jest.fn(() => jsonResponse({ detail: "Team access is required" }, false, 403));
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<TeamDashboardPage user={{ user_id: "member-1" }} />));
  await flush();
  expect(container.querySelector('nav[aria-label="Team workspace"]')).toBeNull();
  expect(container.querySelector('[data-testid="team-roster"]')).toBeNull();
  expect(container.textContent).toContain("You are not a team admin yet");
  expect(container.textContent).not.toContain("Maya");
  await act(async () => root.unmount());
});