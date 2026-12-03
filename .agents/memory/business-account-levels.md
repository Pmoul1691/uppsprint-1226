---
name: Business account levels
description: Product and compatibility rules for paid Group, Team, and Organization accounts.
---

Group, Team, and Organization are distinct paid account levels with cumulative dashboard scope: Group has groups; Team adds teams; Organization adds organization-wide rollups. Activation must come from verified billing/account data, never a client-only toggle. Until the Stripe catalog defines separate products, all three levels reuse the existing verified seat-price lookup keys rather than inventing prices.

**Why:** The product needs explicit business account semantics without creating unapproved prices or letting a browser grant paid entitlements. Existing Team customers also predate the setup checklist and must not lose access or be unexpectedly blocked by it.

**How to apply:** New paid business owners complete the resumable checklist after checkout. Invited members are never setup owners. Treat a legacy active account with no explicit level as Team and no setup document as compatibility-complete; project its existing hierarchy into the new dashboard model without a destructive migration. Aggregate progress only across configured parent-child hierarchy edges and every enabled visibility transition.

Business setup completion is server-authoritative, and resumable setup writes must use optimistic concurrency rather than last-writer-wins replacement.

**Why:** Browser navigation state can be forged, and an owner may resume the interview in multiple tabs or devices; without a revision check, an older form can silently overwrite newer interview answers and hierarchy decisions.

**How to apply:** Gate business dashboards on the persisted setup record, refresh authoritative account state after completion, and require each setup save/completion to atomically match and advance the setup revision. Preserve the no-interview exemption only for already-complete pre-interview accounts.