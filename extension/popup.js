// Popup UI: renders the current phase from the service worker's status and
// ticks the countdown locally between refreshes.

const $ = (id) => document.getElementById(id);

const APP_URL = "https://upsprint.io/app";

let current = null; // last get-status payload
let localSecondsLeft = null;
let refreshTimer = null;

const PHASE_META = {
  focus: { label: "Focus", cls: "focus" },
  recovery: { label: "Recovery", cls: "recovery" },
  break: { label: "Break", cls: "break" },
  off: { label: "Day complete", cls: "off" },
};

function fmt(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function show(viewId) {
  for (const id of ["view-signed-out", "view-reauth", "view-main"]) {
    $(id).classList.toggle("hidden", id !== viewId);
  }
}

function renderStatus() {
  if (!current || !current.status) return;
  const st = current.status;
  const meta = PHASE_META[st.state] || PHASE_META.off;

  const label = $("phase-label");
  label.textContent = meta.label;
  label.className = `phase-label ${meta.cls}`;

  const fill = $("progress-fill");

  if (st.state === "focus" || st.state === "recovery") {
    $("phase-sprint").textContent = `Sprint ${st.sprint.id}: ${st.sprint.name}`;
    $("phase-countdown").textContent = fmt(localSecondsLeft);
    const done = st.secondsTotal - localSecondsLeft;
    fill.style.width = `${Math.max(0, Math.min(100, (done / st.secondsTotal) * 100))}%`;
    fill.className = `progress-fill${st.state === "recovery" ? " recovery" : ""}`;
  } else if (st.state === "break") {
    $("phase-sprint").textContent = `Next: Sprint ${st.nextSprint.id}: ${st.nextSprint.name}`;
    $("phase-countdown").textContent = fmt(localSecondsLeft);
    fill.style.width = "0%";
  } else {
    $("phase-sprint").textContent = "All sprints behind you. Plan tomorrow, then rest.";
    $("phase-countdown").textContent = "...";
    fill.style.width = "0%";
  }
}

function applyResponse(resp) {
  current = resp;

  if (!resp.signedIn) {
    show("view-signed-out");
    return;
  }
  if (resp.needsReauth) {
    show("view-reauth");
    return;
  }
  show("view-main");

  const st = resp.status;
  localSecondsLeft =
    st.state === "break" ? st.secondsUntil : st.secondsLeft || 0;

  $("toggle-block").checked = !!resp.settings.autoBlock;
  $("toggle-notify").checked = !!resp.settings.notifications;
  if (document.activeElement !== $("blocklist-input")) {
    $("blocklist-input").value = (resp.settings.blocklist || []).join("\n");
  }

  const u = resp.user || {};
  $("user-label").textContent = u.name || u.email || "Signed in";

  renderStatus();
}

function refresh() {
  chrome.runtime.sendMessage({ type: "get-status" }, (resp) => {
    if (chrome.runtime.lastError || !resp) return;
    applyResponse(resp);
  });
}

function sanitizeBlocklist(text) {
  const out = [];
  for (let line of text.split("\n")) {
    line = line.trim().toLowerCase();
    if (!line) continue;
    line = line.replace(/^https?:\/\//, "").replace(/^www\./, "");
    line = line.split("/")[0].split("?")[0];
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(line) && !out.includes(line)) {
      out.push(line);
    }
  }
  return out;
}

// --- events -----------------------------------------------------------------

$("btn-sign-in").addEventListener("click", () => {
  chrome.tabs.create({ url: APP_URL });
});
$("btn-reauth").addEventListener("click", () => {
  chrome.tabs.create({ url: APP_URL });
});
$("link-open-app").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: APP_URL });
});
$("link-sign-out").addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.sendMessage({ type: "sign-out" }, () => refresh());
});

$("toggle-block").addEventListener("change", async (e) => {
  const enabled = e.target.checked;
  if (enabled) {
    // Redirecting blocked sites to our branded page needs host permissions.
    // Ask once, inside this user gesture. If declined, blocking still works
    // via plain block rules (Chrome's own error page).
    try {
      await chrome.permissions.request({ origins: ["<all_urls>"] });
    } catch (err) {
      // Denied or unavailable; background degrades to block-type rules.
    }
  }
  chrome.runtime.sendMessage({
    type: "set-settings",
    settings: { autoBlock: enabled },
  });
});
$("toggle-notify").addEventListener("change", (e) => {
  chrome.runtime.sendMessage({
    type: "set-settings",
    settings: { notifications: e.target.checked },
  });
});

$("btn-save-blocklist").addEventListener("click", () => {
  const blocklist = sanitizeBlocklist($("blocklist-input").value);
  chrome.runtime.sendMessage(
    { type: "set-settings", settings: { blocklist } },
    (resp) => {
      if (resp && resp.settings) {
        $("blocklist-input").value = resp.settings.blocklist.join("\n");
        const note = $("blocklist-saved");
        note.classList.remove("hidden");
        setTimeout(() => note.classList.add("hidden"), 1500);
      }
    }
  );
});

// --- loops ------------------------------------------------------------------

setInterval(() => {
  if (localSecondsLeft != null && localSecondsLeft > 0) {
    localSecondsLeft -= 1;
    renderStatus();
    if (localSecondsLeft <= 0) refresh(); // phase just flipped; re-sync
  }
}, 1000);

refreshTimer = setInterval(refresh, 15000);
refresh();
