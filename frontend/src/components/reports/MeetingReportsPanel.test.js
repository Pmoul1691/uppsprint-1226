import React, { act } from "react";
import { createRoot } from "react-dom/client";

import MeetingReportsPanel from "./MeetingReportsPanel";

const jsonResponse = (body, ok = true) => Promise.resolve({
  ok,
  json: () => Promise.resolve(body),
});

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const renderPanel = async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<MeetingReportsPanel />);
  });
  await flush();
  return { container, root };
};

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem("ultradia-token", "test-token");
  global.fetch = jest.fn((url) => {
    if (url.endsWith("/api/meeting-reports/digest-settings")) {
      return jsonResponse({ cadence: "weekly", can_manage: false });
    }
    if (url.endsWith("/api/meeting-reports/report-1")) {
      return jsonResponse({
        report: {
          report_id: "report-1",
          scope: "individual",
          room_label: "Planning room",
          created_at: "2026-08-21T16:00:00Z",
          summary: {
            title: "Launch planning",
            overview: "Maya described the launch plan.",
            contributions: ["Drafted the launch sequence"],
            action_items: [{ action: "Finish the brief", owner: "Maya" }],
          },
          transcript_available: true,
          transcript_expires_at: "2026-11-19T16:00:00Z",
          transcript_text: "Maya: The launch brief is maya@example.com.",
        },
      });
    }
    if (url.endsWith("/api/meeting-reports")) {
      return jsonResponse({
        reports: [{
          report_id: "report-1",
          scope: "individual",
          room_label: "Planning room",
          title: "Launch planning",
          overview: "Maya described the launch plan.",
          created_at: "2026-08-21T16:00:00Z",
          brand_profile: {
            display_name: "Northstar Program",
            logo_url: "https://assets.example.com/northstar.png",
            visual_treatment: "forest",
            is_standard: false,
            source: "group",
          },
        }],
      });
    }
    return jsonResponse({}, false);
  });
});

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  jest.clearAllMocks();
});

test("renders an authorized report and its private transcript without email leakage", async () => {
  const { container, root } = await renderPanel();
  expect(container.textContent).toContain("Launch planning");
  expect(container.textContent).toContain("Northstar Program");
  await act(async () => {
    container.querySelector('[data-testid="meeting-report-report-1"]').click();
  });
  await flush();
  expect(container.textContent).toContain("Maya described the launch plan.");
  expect(container.textContent).toContain("Read private transcript");
  expect(container.textContent).toContain("[private]");
  expect(container.textContent).not.toContain("maya@example.com");
  await act(async () => root.unmount());
});

test("hides digest settings when the server says the member cannot manage them", async () => {
  const { container, root } = await renderPanel();
  expect(container.querySelector('[data-testid="meeting-reports-settings"]')).toBeNull();
  await act(async () => root.unmount());
});

test("uses semantic Mist + Coral variables for the light member archive", async () => {
  const { container, root } = await renderPanel();
  const panel = container.querySelector('[data-testid="meeting-reports-panel"]');
  expect(panel.className).toContain("bg-[var(--report-bg)]");
  expect(panel.style.getPropertyValue("--report-bg")).toBe("var(--bg-primary)");
  expect(panel.style.getPropertyValue("--report-surface")).toBe("var(--surface)");
  expect(panel.style.getPropertyValue("--report-action")).toBe("var(--app-action)");
  await act(async () => root.unmount());
});

test("shows digest settings only from the server-provided capability", async () => {
  global.fetch.mockImplementation((url) => {
    if (url.endsWith("/api/meeting-reports/digest-settings")) {
      return jsonResponse({ cadence: "monthly", can_manage: true });
    }
    return jsonResponse({ reports: [] });
  });
  const { container, root } = await renderPanel();
  expect(container.querySelector('[data-testid="meeting-reports-settings"]')).toBeTruthy();
  await act(async () => root.unmount());
});

test("lets an authorized facilitator preview and save approved report branding", async () => {
  global.fetch.mockImplementation((url, options = {}) => {
    if (url.includes("/api/meeting-reports/brand-profile")) {
      if (options.method === "PUT") {
        return jsonResponse({
          profile: {
            enabled: true,
            display_name: "Northstar Program",
            logo_url: "https://assets.example.com/northstar.png",
            visual_treatment: "forest",
            configured: true,
          },
          effective_profile: {
            display_name: "Northstar Program",
            logo_url: "https://assets.example.com/northstar.png",
            visual_treatment: "forest",
            source: "group",
          },
        });
      }
      return jsonResponse({
        target: { scope: "group", group_id: "group-alpha", label: "Alpha" },
        profile: {
          enabled: true,
          display_name: "Northstar Program",
          logo_url: "https://assets.example.com/northstar.png",
          visual_treatment: "forest",
          configured: true,
        },
        effective_profile: {
          display_name: "Northstar Program",
          logo_url: "https://assets.example.com/northstar.png",
          visual_treatment: "forest",
          source: "group",
        },
      });
    }
    if (url.endsWith("/api/meeting-reports/digest-settings")) {
      return jsonResponse({ cadence: "weekly", can_manage: true });
    }
    if (url.endsWith("/api/meeting-reports")) {
      return jsonResponse({
        reports: [],
        brand_targets: [{
          scope: "group",
          group_id: "group-alpha",
          label: "Alpha",
        }],
      });
    }
    return jsonResponse({}, false);
  });

  const { container, root } = await renderPanel();
  await act(async () => {
    container.querySelector('[data-testid="meeting-reports-branding"]').click();
  });
  await flush();
  expect(container.textContent).toContain("Email and archive preview");
  expect(container.textContent).toContain("Northstar Program");

  await act(async () => {
    container.querySelector('[data-testid="report-brand-save"]').click();
  });
  await flush();
  const saveCall = global.fetch.mock.calls.find(([, options]) => options?.method === "PUT");
  expect(saveCall[0]).toContain("scope=group");
  expect(JSON.parse(saveCall[1].body)).toEqual({
    enabled: true,
    display_name: "Northstar Program",
    logo_url: "https://assets.example.com/northstar.png",
    visual_treatment: "forest",
  });
  expect(container.textContent).toContain("Saved for future reports");
  await act(async () => root.unmount());
});