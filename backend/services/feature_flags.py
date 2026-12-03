"""Per-user feature flags for staged product changes.

Each flag has one switch, the env var `<NAME>_MODE`:

- ``on``: on for everyone (the default for flags listed as on below).
- ``off``: off for everyone. This is the global kill switch and also beats
  any per-account ``true``.
- ``allowlist``: on only for emails in `<NAME>_EMAILS` (comma separated).

Per account, `users.feature_flags.<name>` set to false turns the flag off for
that member, and true turns it on in allowlist mode. Changing the env var
needs a restart of the API; per-account changes take effect on next load.
Restricted previews are the exception: only the explicit email allowlist can
grant access, including in ``on`` mode. Account overrides may only opt out.
"""
import os

DEFAULT_MODES = {
    # Live for every account on every host since Nov 28, 2026.
    "one_screen_today": "on",
    "meet_room_layout": "off",
    "outreach_notes": "off",
}
KNOWN_FLAGS = tuple(DEFAULT_MODES)
MODES = ("on", "off", "allowlist")
RESTRICTED_PREVIEWS = {"meet_room_layout", "outreach_notes"}


def mode(name):
    raw = str(os.environ.get(f"{name.upper()}_MODE", "")).strip().lower()
    return raw if raw in MODES else DEFAULT_MODES.get(name, "off")


def _allowlist(name):
    raw = os.environ.get(f"{name.upper()}_EMAILS", "")
    return {item.strip().lower() for item in raw.split(",") if item.strip()}


def enabled(user, name):
    current = mode(name)
    if current == "off":
        return False
    override = (user.get("feature_flags") or {}).get(name)
    # Preview enrollment is deliberately narrower than ordinary feature flags.
    # An admin or a stray account override cannot grant another member access.
    if name in RESTRICTED_PREVIEWS:
        return (override is not False
                and str(user.get("email") or "").strip().lower() in _allowlist(name))
    if isinstance(override, bool):
        return override
    if current == "on":
        return True
    return str(user.get("email") or "").strip().lower() in _allowlist(name)


def flags_for(user):
    return {name: enabled(user, name) for name in KNOWN_FLAGS}
