---
name: Stripe v15 StripeObject .get() footgun
description: In stripe-python v15 the SDK resource objects lack dict .get(); call .to_dict() before any dict-style access. Covers webhook/checkout/subscription fan-out and test mocks.
---

# Stripe v15: StripeObject has no dict `.get()`

In the installed `stripe` (v15) SDK, API resource objects — `Event["data"]["object"]`,
`Subscription.retrieve(...)`, `checkout.Session.retrieve_async(...)`, items yielded by
`Subscription.list(...).auto_paging_iter()`, `Subscription.modify(...)` — are `StripeObject`
instances that do **NOT** support the dict `.get()` method. `obj.get("x")` raises
`AttributeError: 'StripeObject' object has no attribute 'get'` (the webhook handler surfaced
this as a generic `{"status":"error","message":"get"}`).

**What still works on a raw StripeObject:** attribute access (`sess.id`, `session.url`,
`sub.mode`, `sess.line_items.data[0].price.unit_amount`) and subscript (`obj["key"]`).
It is ONLY the dict helper `.get()` (and nested `.get()` on children) that is missing.

**Fix:** call `.to_dict()` to get a fully **recursive** plain dict/list (nested `metadata`,
`items.data`, etc. all become real dicts, so `.get()` and nested access are safe).
- `to_dict_recursive` does NOT exist on these objects.
- `dict(obj)` is shallow — children stay StripeObjects — so it is NOT a substitute.
- `.retrieve()` / `.modify()` return an object or raise, so inside existing try/except no extra None-guard is needed.

**Why:** any future code that adds a Stripe call and does `result.get(...)` re-hits this.
Convert with `.to_dict()` right at the call site whenever you'll use dict-style access.

**How to apply / fan-out:** every site that does `.get()` (or nested dict access) on a
retrieved/listed/modified Stripe object needs `.to_dict()`. Sites that use ONLY attribute
access (`.id`, `.url`, `.mode`) do NOT — don't touch those.

**Test mocks:** unit tests that mock `stripe.Subscription.retrieve.return_value = {plain dict}`
break once production calls `.to_dict()`. Instead set
`mock.Subscription.retrieve.return_value.to_dict.return_value = {dict}` (MagicMock), so
`retrieve(...).to_dict()` yields the dict.

## API version compatibility is separate from SDK compatibility

Billing checks must exercise the shapes actually delivered by the configured
webhook API version. Current Stripe invoices can put the subscription under
`parent.subscription_details.subscription`, and subscription billing boundaries
can live on `items.data` rather than the subscription itself. Retain compatibility
with older payloads when supporting historical events and subscriptions.

**Why:** a successful webhook delivery can acknowledge an event without applying
the intended billing change if the handler looks only for a removed legacy field.
An SDK upgrade alone does not ensure the event schema matches older code.

**How to apply:** test signed invoice and subscription events against both payload
shapes, including payment failure, recovery, scheduled cancellation, and actual
termination. Verify dates in both the billing display and cancellation response.
