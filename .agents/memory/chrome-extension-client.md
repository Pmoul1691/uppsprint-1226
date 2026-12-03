---
name: Chrome extension client (extension/)
description: MV3 extension is a standalone client of the production API — auth pickup pattern, DNR redirect host-permission gotcha, prefs-endpoint sparseness.
---

# Chrome extension client

`extension/` is a Manifest V3 Chrome extension (badge sprint clock, phase
notifications, focus-time distraction blocking). It is a standalone client of
the PRODUCTION API (`https://ultradia.io`) — no backend changes, no build step;
the folder zips directly for the Chrome Web Store.

## Auth pattern — no separate login

A content script on `https://ultradia.io/*` reads localStorage
`ultradia-token` / `ultradia-user` / `ultradia-day-start` and relays them to
the service worker. Rules that keep this safe:
- A logged-out site tab NEVER clears extension auth — sign-out is explicit
  from the popup only (otherwise any pre-login page load would log the
  extension out).
- The `ultradia-auth` handler verifies `sender.url` starts with
  `https://ultradia.io/` (defense in depth if content-script matches ever
  widen). Web pages cannot reach `onMessage` without `externally_connectable`,
  which is intentionally absent.
- 401/403 from the API sets a `needsReauth` flag → popup shows "reconnect";
  network errors keep last known prefs (offline-tolerant).

## declarativeNetRequest redirect gotcha (silent failure)

DNR `redirect` rules require host permissions for the MATCHED request URL —
with only the `declarativeNetRequest` permission, `updateDynamicRules`
succeeds but the redirect silently never fires. **Why:** Chrome treats
redirect/modifyHeaders as data access; `block`/`allow` need no host perms.
**How to apply:** manifest has `optional_host_permissions: ["<all_urls>"]`;
the popup calls `chrome.permissions.request` inside the enable-toggle user
gesture; `applyBlocking` checks `permissions.contains` per tick and degrades
to `type:"block"` rules (Chrome's own error page) when the grant is missing,
so blocking works either way.

## Other invariants

- The preferences GET returns a sparse doc — may omit `sprints_per_day`
  (default 2, matching the app), `day_start_time`, `sprint_durations`.
- Schedule math is a hand-synced copy — see sprint-schedule-fanout.md.
- Badge colors follow app semantics: focus red #B3402A, recovery green
  #1E7A46; break/off = empty badge with tooltip only.
