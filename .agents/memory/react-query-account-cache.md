---
name: React-Query account-scoped cache hygiene
description: Why account-owned react-query keys (e.g. ['profile']) stay isolated across logout/login, and what to keep true when adding new authed surfaces.
---

# React-Query account-scoped cache hygiene

Account-owned queries are cached under bare, user-agnostic keys — notably
`['profile']` (GET /api/profile/me) and `['commitments']` — and these keys are
SHARED across surfaces (App.js priming, Results/DashboardPage, and now the Focus
page top dashboard). They are NOT scoped by user id.

The only thing keeping user A's cached data from showing to user B after an
in-session account switch is `queryClient.clear()` in `App.js handleLogout`.

**Why:** without that clear, react-query synchronously serves the previous
user's cached `['profile']` (within staleTime, default 60s) before refetching.
Focus is the post-login landing page, so a same-session A→logout→B→login could
flash A's execution stats. Architect flagged this when the Focus dashboard was
added; fix was the logout-time clear (chosen over per-key user scoping so it
hardens every consumer at once).

**How to apply:** when adding any new authed surface that reads an account-scoped
react-query key, you may reuse the bare key to share cache — but do NOT assume
isolation comes from the key. It comes from the logout clear. If you ever remove
or bypass `queryClient.clear()` on the auth boundary, switch account-scoped keys
to include the user id (e.g. `['profile', user?.user_id]`) instead.
