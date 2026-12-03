jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
}));
import React, { act } from "react";
import { createRoot } from "react-dom/client";

jest.mock("./ui/enhanced-button", () => ({
  EnhancedButton: ({
    children,
    loading,
    variant,
    size,
    isDarkMode,
    fullWidth,
    ...props
  }) => (
    <button {...props} disabled={loading || props.disabled}>{children}</button>
  ),
}));
jest.mock("../lib/billingPortal", () => ({ openBillingPortal: jest.fn() }));

import NotificationSettings from "./NotificationSettings";

const response = (body, ok = true, status = 200) => Promise.resolve({
  ok,
  status,
  json: () => Promise.resolve(body),
});

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith("/api/notifications/preferences") && options.method === "PUT") {
      return response({ success: true });
    }
    if (url.endsWith("/api/notifications/preferences")) {
      return response({
        preferences: {
          daily_digest: true,
          digest_time: "07:00",
          meeting_report_emails: true,
          partner_match_alerts: true,
          cowork_session_reminders: true,
        },
      });
    }
    return response({}, false, 404);
  });
});

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  jest.clearAllMocks();
});

test("members can opt out of immediate meeting reports and report digests", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <NotificationSettings
        isDarkMode={false}
        user={{ email: "member@example.com" }}
        setActiveTab={jest.fn()}
      />
    );
  });
  await flush();
  await flush();

  const toggle = container.querySelector('[data-testid="toggle-meeting-report-emails"]');
  expect(toggle).toBeTruthy();
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () => toggle.click());
  expect(
    container
      .querySelector('[data-testid="toggle-meeting-report-emails"]')
      .getAttribute("aria-checked")
  ).toBe("false");

  await act(async () => {
    container.querySelector('[data-testid="save-preferences-btn"]').click();
  });
  await flush();

  const putCall = global.fetch.mock.calls.find(([, options]) => options?.method === "PUT");
  const payload = JSON.parse(putCall[1].body);
  expect(payload.meeting_report_emails).toBe(false);
  await act(async () => root.unmount());
});

test("members can turn off body-double partner match emails", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <NotificationSettings
        isDarkMode={false}
        user={{ email: "member@example.com" }}
        setActiveTab={jest.fn()}
      />
    );
  });
  await flush();
  await flush();

  const toggle = container.querySelector('[data-testid="toggle-partner-match-alerts"]');
  expect(toggle).toBeTruthy();
  expect(toggle.getAttribute("aria-checked")).toBe("true");

  await act(async () => toggle.click());
  expect(
    container
      .querySelector('[data-testid="toggle-partner-match-alerts"]')
      .getAttribute("aria-checked")
  ).toBe("false");

  await act(async () => {
    container.querySelector('[data-testid="save-preferences-btn"]').click();
  });
  await flush();

  const putCall = global.fetch.mock.calls.find(([, options]) => options?.method === "PUT");
  const payload = JSON.parse(putCall[1].body);
  expect(payload.partner_match_alerts).toBe(false);
  await act(async () => root.unmount());
});

test("members can opt out of booked session reminder emails", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <NotificationSettings
        isDarkMode={false}
        user={{ email: "member@example.com" }}
        setActiveTab={jest.fn()}
      />
    );
  });
  await flush();
  await flush();

  const toggle = container.querySelector('[data-testid="toggle-cowork-session-reminders"]');
  expect(toggle).toBeTruthy();
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () => toggle.click());
  expect(
    container
      .querySelector('[data-testid="toggle-cowork-session-reminders"]')
      .getAttribute("aria-checked")
  ).toBe("false");

  await act(async () => {
    container.querySelector('[data-testid="save-preferences-btn"]').click();
  });
  await flush();

  const putCall = global.fetch.mock.calls.find(([, options]) => options?.method === "PUT");
  const payload = JSON.parse(putCall[1].body);
  expect(payload.cowork_session_reminders).toBe(false);
  await act(async () => root.unmount());
});
