---
name: Stripe billing event authority
description: Why billing notifications must reconcile current subscription state rather than trust delivery order or customer identity.
---

Treat invoice and subscription lifecycle events as notifications to reconcile the current subscription, not authoritative snapshots of current access.

**Why:** Historical invoices can arrive after recovery or cancellation. Different event types can have the same second-level timestamp, so timestamp ordering alone cannot choose the correct state. One customer can also have independent personal and team subscriptions or a replacement subscription.

**How to apply:** Match the exact linked subscription, never customer identity alone, for access changes. Read local concurrency state before the provider lookup and fence subsequent writes so an older in-flight lookup cannot overwrite a newer reconciliation or replacement. Keep historical revenue recording separate from current access, and preserve independent OneDay and paid-seat entitlements. Provider failures must remain retryable.
