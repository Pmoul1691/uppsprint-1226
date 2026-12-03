import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock("react-router-dom", () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({ state: null }),
  Link: ({ children, ...props }) => <a {...props}>{children}</a>,
}), { virtual: true });
import BusinessSetupPage from "./BusinessSetupPage";
import BusinessDashboardPage from "./BusinessDashboardPage";
import TeamsCheckoutModal from "../ultradia/TeamsCheckoutModal";

const renderWithRouter = (node) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  act(() => { createRoot(container).render(node); });
  return container;
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const setTextarea = (element, value) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("business components use the server contract", () => {
  beforeEach(() => { global.fetch = jest.fn(); });

  test("runs the level-aware interview one question at a time and saves partial context", async () => {
    const initial = {
      account_level: "organization",
      interview_required: true,
      setup_complete: false,
      interview: { objective: "", daily_commitments: "", desired_results: "" },
      profile: { name: "Northstar" },
      members: [],
      teams: [],
      groups: [],
      visibility: {},
      steps: [{ key: "interview", label: "Shared direction", complete: false }],
    };
    global.fetch
      .mockResolvedValueOnce({ ok: true, json: async () => initial })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ...initial,
          interview: {
            objective: "Help every customer reach value sooner",
            daily_commitments: "",
            desired_results: "",
          },
        }),
      });

    const container = renderWithRouter(<BusinessSetupPage />);
    await act(async () => { await flush(); });
    expect(container.textContent).toContain("What is your organization trying to accomplish?");

    await act(async () => {
      setTextarea(
        container.querySelector('[data-testid="input-interview-objective"]'),
        "Help every customer reach value sooner",
      );
    });
    await act(async () => {
      container.querySelector('[data-testid="button-interview-next"]').click();
      await flush();
    });

    const request = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(request.interview).toEqual({
      objective: "Help every customer reach value sooner",
      daily_commitments: "",
      desired_results: "",
    });
    expect(container.textContent).toContain("Which daily Commitments should move your organization forward?");
  });

  test("resumes completed interview answers at review before structure setup", async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        account_level: "group",
        interview_required: true,
        setup_complete: false,
        interview: {
          objective: "Launch a dependable service",
          daily_commitments: "Review blockers and complete the next useful action",
          desired_results: "Customers receive value consistently",
        },
        profile: { name: "Northstar" },
        members: [],
        teams: [],
        groups: [],
        visibility: {},
        steps: [{ key: "interview", label: "Shared direction", complete: true }],
      }),
    });

    const container = renderWithRouter(<BusinessSetupPage />);
    await act(async () => { await flush(); });
    expect(container.querySelector('[data-testid="interview-review"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="text-review-objective"]').textContent).toContain("dependable service");

    await act(async () => {
      container.querySelector('[data-testid="button-continue-structure"]').click();
    });
    expect(container.querySelector('[data-testid="input-business-name"]').value).toBe("Northstar");
    expect(container.querySelector('[data-testid="button-review-interview"]')).not.toBeNull();
  });

  test("renders safe progress when steps are absent and sends exact visibility keys", async () => {
    global.fetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ account_level: "team", setup_complete: false, profile: { name: "Northstar", description: "A clear aim" }, members: [], teams: [], groups: [], visibility: {} }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ account_level: "team", setup_complete: false, profile: { name: "Northstar", description: "A clear aim" }, members: [], teams: [], groups: [], visibility: { share_group_progress_with_team: true } }) });
    const container = renderWithRouter(<BusinessSetupPage />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('[data-testid="input-business-name"]').value).toBe("Northstar");
    container.querySelector('[data-testid="checkbox-visibility-share_group_progress_with_team"]').click();
    container.querySelector('[data-testid="button-save-setup"]').click();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    const request = JSON.parse(global.fetch.mock.calls[1][1].body);
    expect(request.visibility).toEqual({ share_individual_progress_with_group: false, share_group_progress_with_team: true, share_team_progress_with_organization: false });
    expect(request.profile.description).toBe("A clear aim");
  });

  test("renders top-level dashboard metrics and switches authorized scopes", async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ account: { account_level: "organization", interview: { objective: "Make customer progress easier", daily_commitments: "Resolve the next blocker", desired_results: "Faster, calmer launches" } }, viewer: { is_account_owner: true }, dashboards: [{ scope: "team", scope_id: "one", name: "Design", member_count: 4, open_commitments: 2, commitments_completed_today: 3, sprints_completed_today: 1, active_streaks: 2 }, { scope: "group", scope_id: "two", name: "Launch", member_count: 2, open_commitments: 1, commitments_completed_today: 1, sprints_completed_today: 4, active_streaks: 1 }] }) });
    const container = renderWithRouter(<BusinessDashboardPage user={{ account_level: "organization", is_account_owner: true }} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.textContent).toContain("Design");
    expect(container.querySelector('[data-testid="metric-sprints_completed_today"]').textContent).toContain("1");
    expect(container.querySelector('[data-testid="dashboard-objective"]').textContent).toContain("customer progress");
    expect(container.querySelector('[data-testid="dashboard-desired-results"]').textContent).toContain("calmer launches");
    container.querySelector('[data-testid="button-scope-two"]').click();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(container.querySelector('[data-testid="metric-sprints_completed_today"]').textContent).toContain("4");
    expect(container.querySelector('[data-testid="link-manage-members"]')).not.toBeNull();
  });

  test("checkout payload carries the selected account level", async () => {
    global.fetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ per_seat_display: "$25", total_display: "$125" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ url: "https://checkout.example" }) });
    const container = renderWithRouter(<TeamsCheckoutModal open user={{ id: "owner" }} onClose={() => {}} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    container.querySelector('[data-testid="teams-account-level-organization"]').click();
    const name = container.querySelector('[data-testid="teams-name-input"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(name, "Northstar");
    name.dispatchEvent(new Event("change", { bubbles: true }));
    container.querySelector('[data-testid="teams-submit-btn"]').click();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const checkoutCall = global.fetch.mock.calls.find((call) => call[0].includes("/api/teams/checkout"));
    expect(JSON.parse(checkoutCall[1].body).account_level).toBe("organization");
  });
});