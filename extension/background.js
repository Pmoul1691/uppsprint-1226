// Upsprint extension service worker: badge sprint clock, phase notifications,
// and focus-time distraction blocking. All sprint math comes from schedule.js
// (a hand-synced copy of the app's canonical schedule); user personalization
// (day start, sprints/day, custom durations) comes from the Upsprint API.

import { phaseNow, hhmmToMinutes, DEFAULT_DAY_START } from "./schedule.js";

const API_BASE = "https://upsprint.io";

const COLORS = { focus: "#B3402A", recovery: "#1E7A46" };

const DEFAULT_SETTINGS = {
  autoBlock: false,
  notifications: true,
  blocklist: [
    "x.com",
    "twitter.com",
    "facebook.com",
    "instagram.com",
    "reddit.com",
    "youtube.com",
    "tiktok.com",
    "netflix.com",
  ],
};

const store = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (obj) => chrome.storage.local.set(obj),
  remove: (keys) => chrome.storage.local.remove(keys),
};

// ---------------------------------------------------------------------------
// Derived state
// ---------------------------------------------------------------------------

const getDayStartMin = (state) => {
  const fromPrefs = hhmmToMinutes(state.prefs?.day_start_time);
  if (fromPrefs != null) return fromPrefs;
  const fromSite = hhmmToMinutes(state.dayStart);
  if (fromSite != null) return fromSite;
  return hhmmToMinutes(DEFAULT_DAY_START);
};

const computeStatus = (state) =>
  phaseNow(new Date(), {
    // App default is 2 sprints/day (SPRINTS_PER_DAY_DEFAULT); the preferences
    // endpoint omits the field until the user saves it, so fall back to 2.
    dayStartMin: getDayStartMin(state),
    sprintsPerDay: state.prefs?.sprints_per_day || 2,
    sprintDurations: state.prefs?.sprint_durations || {},
  });

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function refreshPrefs() {
  const state = await store.get(["token"]);
  if (!state.token) return;
  try {
    const res = await fetch(`${API_BASE}/api/user/preferences`, {
      headers: { Authorization: `Bearer ${state.token}` },
    });
    if (res.status === 401 || res.status === 403) {
      await store.set({ needsReauth: true });
      return;
    }
    if (!res.ok) return; // transient server issue; keep last known prefs
    const prefs = await res.json();
    await store.set({ prefs, needsReauth: false, prefsFetchedAt: Date.now() });
  } catch (e) {
    // Offline; keep last known prefs.
  }
}

// ---------------------------------------------------------------------------
// Distraction blocking (declarativeNetRequest dynamic rules)
// ---------------------------------------------------------------------------

const RULE_ID_BASE = 1000;

async function applyBlocking(shouldBlock, blocklist) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const existingIds = existing.map((r) => r.id);

  if (!shouldBlock || !blocklist.length) {
    if (existingIds.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: existingIds,
      });
    }
    return;
  }

  // DNR `redirect` rules only take effect when the extension holds host
  // permissions for the matched URLs. If the user declined the optional
  // <all_urls> grant, degrade to plain `block` rules (Chrome's own error
  // page instead of our branded one); blocking still works either way.
  let canRedirect = false;
  try {
    canRedirect = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  } catch (e) {
    // permissions API unavailable; fall through to block-type rules
  }

  const desired = blocklist.map((domain, i) => ({
    id: RULE_ID_BASE + i,
    priority: 1,
    action: canRedirect
      ? { type: "redirect", redirect: { extensionPath: "/blocked.html" } }
      : { type: "block" },
    condition: {
      urlFilter: `||${domain}^`,
      resourceTypes: ["main_frame"],
    },
  }));

  // Only rewrite when the rule set actually differs (cheap dedupe by fingerprint).
  const fingerprint = (rules) =>
    rules
      .map((r) => `${r.id}:${r.action.type}:${r.condition.urlFilter}`)
      .sort()
      .join("|");
  if (fingerprint(existing) === fingerprint(desired)) return;

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingIds,
    addRules: desired,
  });
}

// ---------------------------------------------------------------------------
// Tick: badge + notifications + blocking
// ---------------------------------------------------------------------------

async function tick() {
  const state = await store.get([
    "token",
    "prefs",
    "dayStart",
    "settings",
    "lastPhaseKey",
    "needsReauth",
  ]);
  const settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };

  if (!state.token) {
    await chrome.action.setBadgeText({ text: "" });
    await chrome.action.setTitle({ title: "UpSprint.io" });
    await applyBlocking(false, []);
    return;
  }

  const status = computeStatus(state);
  const mins = Math.ceil((status.secondsLeft || 0) / 60);

  if (status.state === "focus") {
    await chrome.action.setBadgeBackgroundColor({ color: COLORS.focus });
    await chrome.action.setBadgeText({ text: String(mins) });
    await chrome.action.setTitle({
      title: "UpSprint.io",
    });
  } else if (status.state === "recovery") {
    await chrome.action.setBadgeBackgroundColor({ color: COLORS.recovery });
    await chrome.action.setBadgeText({ text: String(mins) });
    await chrome.action.setTitle({
      title: "UpSprint.io",
    });
  } else if (status.state === "break") {
    await chrome.action.setBadgeText({ text: "" });
    const until = Math.ceil(status.secondsUntil / 60);
    await chrome.action.setTitle({
      title: "UpSprint.io",
    });
  } else {
    await chrome.action.setBadgeText({ text: "" });
    await chrome.action.setTitle({
      title: "UpSprint.io",
    });
  }

  // Phase-transition notifications (focus start, recovery start, day end).
  const phaseKey = `${status.state}:${status.sprint ? status.sprint.id : ""}`;
  if (state.lastPhaseKey && state.lastPhaseKey !== phaseKey && settings.notifications) {
    if (status.state === "focus") {
      notify(
        `Sprint ${status.sprint.id}: ${status.sprint.name}`,
        "Focus begins. Phone away, one app open, door closed."
      );
    } else if (status.state === "recovery") {
      notify(
        "Recovery",
        `Step away from the screen for ${mins} minutes. You earned it.`
      );
    } else if (status.state === "off" && state.lastPhaseKey.startsWith("recovery")) {
      notify("Day complete", "All sprints are behind you. Plan tomorrow, then rest.");
    }
  }
  if (state.lastPhaseKey !== phaseKey) {
    await store.set({ lastPhaseKey: phaseKey });
  }

  await applyBlocking(
    settings.autoBlock && status.state === "focus",
    settings.blocklist
  );
}

function notify(title, message) {
  chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 1,
  });
}

// ---------------------------------------------------------------------------
// Messages (content script + popup + blocked page)
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "ultradia-auth" && msg.token) {
      // Defense in depth: only accept auth relayed by our content script on
      // upsprint.io or the legacy ultradia.io transition host, so a future
      // content-script match expansion can't widen
      // the auth surface.
      if (
        !sender.url ||
        (!sender.url.startsWith("https://upsprint.io/") &&
          !sender.url.startsWith("https://ultradia.io/"))
      ) {
        sendResponse({ ok: false });
        return;
      }
      let user = null;
      try {
        const parsed = JSON.parse(msg.user || "null");
        if (parsed) user = { name: parsed.name || "", email: parsed.email || "" };
      } catch (e) {
        // Malformed user JSON; token alone is enough.
      }
      const prev = await store.get(["token"]);
      await store.set({
        token: msg.token,
        user,
        dayStart: msg.dayStart || null,
        needsReauth: false,
      });
      if (prev.token !== msg.token) await refreshPrefs();
      await tick();
      sendResponse({ ok: true });
    } else if (msg.type === "get-status") {
      const state = await store.get([
        "token",
        "user",
        "prefs",
        "dayStart",
        "settings",
        "needsReauth",
      ]);
      const settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
      sendResponse({
        signedIn: !!state.token,
        needsReauth: !!state.needsReauth,
        user: state.user || null,
        status: state.token ? computeStatus(state) : null,
        settings,
      });
    } else if (msg.type === "set-settings") {
      const state = await store.get(["settings"]);
      const settings = {
        ...DEFAULT_SETTINGS,
        ...(state.settings || {}),
        ...msg.settings,
      };
      await store.set({ settings });
      await tick();
      sendResponse({ ok: true, settings });
    } else if (msg.type === "sign-out") {
      await store.remove([
        "token",
        "user",
        "prefs",
        "dayStart",
        "lastPhaseKey",
        "needsReauth",
      ]);
      await tick();
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
  })();
  return true; // keep the message channel open for the async response
});

// ---------------------------------------------------------------------------
// Alarms
// ---------------------------------------------------------------------------

async function ensureAlarms() {
  await chrome.alarms.create("tick", { periodInMinutes: 1 });
  await chrome.alarms.create("prefs-refresh", { periodInMinutes: 60 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tick") tick();
  if (alarm.name === "prefs-refresh") refreshPrefs();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarms();
  tick();
});
chrome.runtime.onStartup.addListener(() => {
  ensureAlarms();
  refreshPrefs();
  tick();
});
