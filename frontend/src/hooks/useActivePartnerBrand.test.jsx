import React, { act } from "react";
import { createRoot } from "react-dom/client";
import useActivePartnerBrand from "./useActivePartnerBrand";
import { authFetch } from "@/lib/queryClient";

jest.mock("@/lib/queryClient", () => ({ authFetch: jest.fn() }));

function Probe({ user, disabled = false }) {
  const org = useActivePartnerBrand(user, disabled);
  return <span>{org?.name || "No partner brand"}</span>;
}

test("active brokerage brand is user-scoped and cleared when the user logs out", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockResolvedValue({ organization: { organization_id: 4, program_style: "brokerage", name: "Fulton Grace" } });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<Probe user={{ user_id: "u1" }} />);
      await Promise.resolve();
    });
    expect(host.textContent).toBe("Fulton Grace");
    await act(async () => root.render(<Probe user={null} />));
    expect(host.textContent).toBe("No partner brand");
  } finally {
    act(() => root.unmount());
    host.remove();
    authFetch.mockReset();
  }
});

test("disabled experiences never request an active organization brand", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  authFetch.mockReset();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Probe user={{ user_id: "u1" }} disabled />));
    expect(authFetch).not.toHaveBeenCalled();
    expect(host.textContent).toBe("No partner brand");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
