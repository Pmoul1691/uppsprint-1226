import React, { act } from "react";
import { createRoot } from "react-dom/client";
import PageLayout from "./PageLayout";

jest.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => jest.fn(),
}));
jest.mock("@/lib/fultonGraceHost", () => ({
  isFultonGraceHost: () => true,
}));

test("shared legal page chrome uses Fulton Grace marks and keeps legal links available", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <PageLayout title="Privacy Policy">
        <p>Policy content</p>
      </PageLayout>
    ));
    expect(host.querySelectorAll('[data-testid="fulton-grace-logo"]').length).toBeGreaterThanOrEqual(2);
    expect(host.querySelector('img[src="/upsprint-logo-red-dots.svg"]')).toBeNull();
    expect(host.querySelector('a[href="/privacy"]')).not.toBeNull();
    expect(host.querySelector('a[href="/terms"]')).not.toBeNull();
    expect(host.textContent).toContain("Powered by UpSprint.io");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
