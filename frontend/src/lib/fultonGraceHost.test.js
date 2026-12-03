import {
  applyFultonGraceDocumentMetadata,
  FULTON_GRACE_DEV_HOST_KEY,
  fultonGraceGateDecision,
  fultonGraceRootDecision,
  isFultonGraceAuthHandoffPath,
  isFultonGraceDevHostOverride,
  isFultonGraceHost,
} from "./fultonGraceHost";

const makeStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
  };
};

test("Fulton Grace host detection is exact and development override persists only in development", () => {
  const storage = makeStorage();
  expect(isFultonGraceHost({ hostname: "fultongrace.upsprint.io", environment: "production", storage })).toBe(true);
  expect(isFultonGraceHost({ hostname: "www.fultongrace.upsprint.io", environment: "production", storage })).toBe(false);
  expect(isFultonGraceHost({ hostname: "localhost", search: "?host=fultongrace", environment: "production", storage })).toBe(false);
  expect(isFultonGraceHost({ hostname: "localhost", search: "?host=fultongrace", environment: "development", storage })).toBe(true);
  expect(storage.getItem(FULTON_GRACE_DEV_HOST_KEY)).toBe("1");
  expect(isFultonGraceHost({ hostname: "localhost", search: "", environment: "development", storage })).toBe(true);
  expect(isFultonGraceHost({ hostname: "localhost", search: "", environment: "production", storage })).toBe(false);
  expect(isFultonGraceDevHostOverride({ hostname: "localhost", environment: "production", storage })).toBe(false);
});

test("host gate waits for canonical membership and fails closed for nonmembers", () => {
  const user = { user_id: "agent-1" };
  expect(fultonGraceGateDecision(user, "loading")).toBe("loading");
  expect(fultonGraceGateDecision(user, "error")).toBe("error");
  expect(fultonGraceGateDecision(user, "nonmember")).toBe("join");
  expect(fultonGraceGateDecision(user, "member")).toBe("allow");
  expect(fultonGraceGateDecision(null, "idle")).toBe("allow");
  expect(isFultonGraceAuthHandoffPath("/auth/callback")).toBe(true);
  expect(isFultonGraceAuthHandoffPath("/auth/magic/token-value")).toBe(true);
  expect(isFultonGraceAuthHandoffPath("/join")).toBe(false);
});

test("host root shows a loader until auth and membership resolve, then separates members from nonmembers", () => {
  const user = { user_id: "agent-1" };
  expect(fultonGraceRootDecision(true, null, "idle")).toBe("loading");
  expect(fultonGraceRootDecision(false, null, "idle")).toBe("program");
  expect(fultonGraceRootDecision(false, user, "loading")).toBe("loading");
  expect(fultonGraceRootDecision(false, user, "nonmember")).toBe("join");
  expect(fultonGraceRootDecision(false, user, "member")).toBe("app");
  expect(fultonGraceRootDecision(false, user, "error")).toBe("error");
});

test("Fulton Grace document metadata updates title, index policy, favicon, and social cards", () => {
  const hostDocument = document.implementation.createHTMLDocument("Generic title");
  hostDocument.head.innerHTML = '<meta name="robots" content="index, follow"><link rel="icon" href="/old.svg">';
  applyFultonGraceDocumentMetadata(hostDocument, "https://fultongrace.upsprint.io");
  expect(hostDocument.title).toBe("Fulton Grace Focus");
  expect(hostDocument.querySelector('meta[name="robots"]').content).toBe("noindex, nofollow");
  expect(hostDocument.querySelector('link[rel="icon"]').href).toBe("https://fultongrace.upsprint.io/brands/fulton-grace-icon.png");
  expect(hostDocument.querySelector('meta[property="og:image"]').content).toBe("https://fultongrace.upsprint.io/brands/fulton-grace-social.png");
  expect(hostDocument.querySelector('link[rel="manifest"]').href).toBe("https://fultongrace.upsprint.io/brands/fulton-grace-manifest.json");
  expect(hostDocument.querySelector('meta[property="og:site_name"]').content).toBe("Fulton Grace Focus");
  expect(hostDocument.querySelector('meta[name="apple-mobile-web-app-title"]').content).toBe("Fulton Grace Focus");
});

test("main-site Fulton Grace entry metadata restores the core brand on departure", () => {
  const { applyFultonGraceEntryName } = require("./fultonGraceHost");
  const doc = document.implementation.createHTMLDocument("UpSprint.io");
  doc.head.innerHTML += '<meta property="og:title" content="UpSprint.io">';
  const restore = applyFultonGraceEntryName(doc);
  expect(doc.title).toBe("Fulton Grace Focus");
  expect(doc.querySelector('meta[property="og:title"]').content).toBe("Fulton Grace Focus");
  restore();
  expect(doc.title).toBe("UpSprint.io");
  expect(doc.querySelector('meta[property="og:title"]').content).toBe("UpSprint.io");
  expect(doc.querySelector('meta[property="og:site_name"]')).toBeNull();
});
