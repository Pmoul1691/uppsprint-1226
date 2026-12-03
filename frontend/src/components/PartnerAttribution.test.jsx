import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { PartnerHostAttribution, PoweredByUpSprint } from "./PartnerAttribution";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

jest.mock("@/lib/fultonGraceHost", () => ({ isFultonGraceHost: jest.fn(() => false) }));

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  isFultonGraceHost.mockReturnValue(false);
});

test("Powered by UpSprint uses the exact linked wording and safe new-tab attributes", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    act(() => root.render(<PoweredByUpSprint />));
    expect(host.querySelector("[data-testid='powered-by-upsprint']").textContent).toBe("Powered by UpSprint.io");
    const link = host.querySelector("a");
    expect(link.getAttribute("href")).toBe("https://upsprint.io");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("aria-label")).toBe("UpSprint.io, opens in a new tab");
  } finally {
    act(() => root.unmount());
  }
});

test("dedicated partner hosts retain attribution on screens without a header", async () => {
  isFultonGraceHost.mockReturnValue(true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PartnerHostAttribution />));
    expect(host.querySelector('[data-testid="partner-host-attribution"]')).not.toBeNull();
    expect(host.textContent).toBe("Powered by UpSprint.io");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("dedicated host fallback does not duplicate a visible header attribution", async () => {
  isFultonGraceHost.mockReturnValue(true);
  const host = document.createElement("div");
  const header = document.createElement("span");
  header.setAttribute("data-testid", "powered-by-upsprint");
  header.getBoundingClientRect = () => ({ width: 140, height: 18, left: 10, top: 10, bottom: 28 });
  document.body.appendChild(header);
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PartnerHostAttribution />));
    expect(host.querySelector('[data-testid="partner-host-attribution"]')).toBeNull();
    await act(async () => { header.remove(); await Promise.resolve(); });
    expect(host.querySelector('[data-testid="partner-host-attribution"]')).not.toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
    header.remove();
  }
});

test("ordinary main-site screens never receive the dedicated-host footer", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PartnerHostAttribution />));
    expect(host.textContent).toBe("");
  } finally {
    act(() => root.unmount());
  }
});

test("dedicated host footer sits in the page flow, never floating", async () => {
  isFultonGraceHost.mockReturnValue(true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PartnerHostAttribution />));
    const footer = host.querySelector('[data-testid="partner-host-attribution"]');
    expect(footer).not.toBeNull();
    expect(footer.className).not.toMatch(/\b(fixed|absolute|sticky)\b/);
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

test("the signed-in app never gets the host footer", async () => {
  isFultonGraceHost.mockReturnValue(true);
  const app = document.createElement("div");
  app.setAttribute("data-signed-in-app", "");
  document.body.appendChild(app);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PartnerHostAttribution />));
    expect(host.querySelector('[data-testid="partner-host-attribution"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
    app.remove();
  }
});
