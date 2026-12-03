import React, { act } from "react";
import { createRoot } from "react-dom/client";
import useFultonGraceMembership from "./useFultonGraceMembership";
import { authFetch } from "@/lib/queryClient";

jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));

function Probe({ user }) {
  const access = useFultonGraceMembership(user, true);
  return <div data-testid="access-state" data-state={access.status} data-name={access.organization?.name || ""} data-org-id={access.organization?.organization_id || ""} />;
}

const render = async (user) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<Probe user={user} />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return { host, root };
};

afterEach(() => authFetch.mockReset());

test("selects the active Fulton Grace membership even when another organization is listed first", async () => {
  authFetch.mockResolvedValue({
    organizations: [
      { organization: { organization_id: 3, slug: "north-star", name: "North Star", program_style: "partner" }, membership: { role: "member", status: "active" } },
      { organization: { organization_id: 42, slug: "fulton-grace", name: "Fulton Grace", program_style: "brokerage" }, membership: { role: "member", status: "active" } },
    ],
  });
  const { host, root } = await render({ user_id: "fg-1" });
  try {
    expect(authFetch).toHaveBeenCalledWith("/api/partner-organizations/mine");
    expect(host.querySelector('[data-testid="access-state"]').dataset.state).toBe("member");
    expect(host.querySelector('[data-testid="access-state"]').dataset.orgId).toBe("42");
    expect(host.querySelector('[data-testid="access-state"]').dataset.name).toBe("Fulton Grace Focus");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("rejects inactive records and marks missing Fulton Grace membership as a nonmember", async () => {
  authFetch.mockResolvedValue({
    organizations: [
      { organization: { organization_id: 42, slug: "fulton-grace", name: "Fulton Grace" }, membership: { role: "member", status: "inactive" } },
    ],
  });
  const { host, root } = await render({ user_id: "former-agent" });
  try {
    expect(host.querySelector('[data-testid="access-state"]').dataset.state).toBe("nonmember");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
