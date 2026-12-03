import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { BrokerageExecutionSummary } from "./PartnerAdminWorkspace";
import { authFetch } from "@/lib/queryClient";

jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));

test("brokerage leadership sees daily commitments and weekly follow-through per agent", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockResolvedValue({
    date: "2025-04-09",
    week_start: "2025-04-07",
    agents: [{
      user_id: "agent-1",
      name: "Riley Chen",
       commitments: [
         { id: 31, title: "Call back 5 expired listings", completed: false },
         { id: 32, title: "Prepare the Lakeview market review", completed: true },
       ],
      week: { completed_sprints: 7, completed_commitments: 4 },
    }],
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<BrokerageExecutionSummary org={{ organization_id: 42, program_style: "brokerage" }} />);
      await Promise.resolve();
    });
    // Let the server select today in the organization's timezone, not the
    // browser's timezone (which may be on another civil day).
    expect(authFetch).toHaveBeenCalledWith("/api/partner-organizations/42/execution-summary");
    expect(host.querySelector('[data-testid="brokerage-execution-summary"]')).toBeTruthy();
    expect(host.querySelector("table")).toBeTruthy();
    expect(host.querySelector('[data-testid="agent-follow-through-agent-1"]')).toBeTruthy();
    expect(host.textContent).toContain("Riley Chen");
    expect(host.textContent).toContain("Call back 5 expired listings");
    expect(host.textContent).toContain("Prepare the Lakeview market review");
    expect(host.textContent).toContain("7 Sprints · 4 Commitments completed");
    expect(host.textContent).not.toMatch(/score|rank|surveillance|student/i);
  } finally {
    act(() => root.unmount());
    host.remove();
    authFetch.mockReset();
  }
});
