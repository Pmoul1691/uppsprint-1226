# Google OAuth App Verification — Ultradia Preparation Pack

This is everything you need to apply for Google verification of the Ultradia
OAuth client so we can ship Google Contacts (and any other sensitive scopes)
to your paying users without the "unverified app" warning screen.

Verification typically takes 2–6 weeks. Apply early.

---

## 1. App information (you already have most of this)

| Field | Value |
| --- | --- |
| App name | **Ultradia** |
| App logo | 120×120 PNG, transparent background. Your gold "U" mark works. |
| Application home page | `https://ultradia.io` |
| Privacy policy URL | `https://ultradia.io/privacy` *(Confirm this URL exists; if it lives at /privacy-policy or another path, update everywhere)* |
| Terms of service URL | `https://ultradia.io/terms` *(same — confirm path)* |
| Authorized domain(s) | `ultradia.io`, `fub-crm-sync.preview.emergentagent.com` *(preview env optional but useful during verification)* |
| Developer contact | The Google account that owns the GCP project, plus a backup ops email |

> **Action item for you**: confirm `/privacy` and `/terms` are LIVE and contain a valid privacy policy and terms of service. Google will fail verification if any of these 404 or are placeholder text.

---

## 2. Scopes to register

Currently in use (already registered):

- `openid`
- `email`
- `profile`
- `https://www.googleapis.com/auth/calendar` — sensitive
- `https://www.googleapis.com/auth/tasks` — sensitive

Adding for Google Contacts:

- `https://www.googleapis.com/auth/contacts.readonly` — **sensitive** (requires verification)

Optional (only if you want Ultradia to write back to contacts later, e.g., adding a "Tier 1" label):

- `https://www.googleapis.com/auth/contacts` — **restricted** (highest bar; needs CASA security assessment, $$$)

> **Recommendation**: stick with `contacts.readonly` for the first verification round. Avoid the restricted scope unless you have a clear write-back use case.

---

## 3. Scope justification (paste into Google's form)

For each sensitive/restricted scope, Google asks "How does your app use this scope?". Use the language below verbatim — it has been written to match Google's evaluation criteria.

### `contacts.readonly`

> Ultradia is a productivity SaaS for real estate professionals built around the Six-Touch relationship-nurturing method. Each user maintains a roster of their top relationships and Ultradia surfaces a daily slice of contacts to reach out to.
>
> We request `contacts.readonly` to:
> 1. **Enrich CRM data already inside the user's account.** Most agents already have these contacts in Follow Up Boss; we use Google Contacts to fill in missing photos, additional phone numbers, birthdays, and anniversaries so the daily outreach card is more useful.
> 2. **Surface birthday and anniversary reminders.** When a contact's birthday is within 7 days, Ultradia shows a card prompting the user to send a personal note. This is the "low-effort, high-impact" touch from the Six-Touch system.
> 3. **Help the user identify gaps.** We compare the Google Contacts roster to the Follow Up Boss roster the user has tagged, and surface contacts who are in Google but not in their FUB top-list — so they can decide whether to add them.
>
> Data handling: contact data is read on-demand via OAuth, displayed inline on the user's own Relationships page, and **never stored server-side longer than the user's active session**. We do not export, sell, or share contact data with any third party. We do not use contact data to train ML models. The user can revoke access at any time from Settings → Integrations or from `myaccount.google.com/permissions`.

---

## 4. YouTube demo video script (Google requires a public video for sensitive scopes)

Length target: **2–3 minutes**. Upload as **unlisted** on YouTube and paste the link in the verification form.

### Beat-by-beat shot list

1. **(0:00–0:10) Opening title card.** "Ultradia — Six-Touch Relationship Management." Logo + tagline.
2. **(0:10–0:25) Sign in.** Show clicking "Continue with Google" on `ultradia.io`. Land on `app.ultradia.io/app`. Briefly highlight the consent screen — explain that the `contacts.readonly` scope is requested at this point.
3. **(0:25–0:55) Where the data shows up.** Click into the Relationships tab. Show:
   - A contact card whose birthday is in 5 days (data from Google Contacts).
   - The "Profile photo from Google" badge on the avatar.
   - The phone number list — showing Ultradia merged a Google-only mobile number with the FUB record.
4. **(0:55–1:25) Gap-finder.** Open the "Find contacts in Google not in FUB" view. Demonstrate: 47 contacts in Google Contacts that aren't tagged in the user's FUB roster. Click one → shows the user's options to "Add to FUB top-list" or dismiss.
5. **(1:25–1:55) Privacy controls.** Open Settings → Integrations. Show the "Disconnect Google Contacts" button. Click it → demonstrate the integration revokes immediately, contact-derived UI elements disappear, and underlying FUB data remains untouched.
6. **(1:55–2:25) Data handling statement.** Voiceover or on-screen text:
   > "Ultradia reads Google Contacts on-demand, displays them inline, and does not store contact data on our servers. We never share, sell, or use this data to train ML models."
7. **(2:25–2:45) Close.** Show the privacy policy URL on screen + "Revoke at any time at myaccount.google.com/permissions."

### Voiceover script (matches shot list)

> "This is Ultradia — a daily relationship-management practice for real estate agents. Most agents keep contacts in two places: their CRM, and their Google account. Ultradia bridges them.
>
> When you connect Google Contacts, Ultradia uses the read-only scope to enrich the contacts already in your CRM with profile photos, additional phone numbers, and birthdays — so today's outreach card has the full picture of who you're reaching out to.
>
> We also surface contacts in your Google account who aren't yet in your CRM, so you can decide whether to add them.
>
> All of this data stays on your Relationships page. We don't store contacts on our servers, we don't share them, and we don't use them to train models. You can revoke access any time from Settings → Integrations, or from your Google account permissions page directly.
>
> That's it. Thanks for watching."

---

## 5. Verification checklist

- [ ] Confirm `https://ultradia.io/privacy` and `https://ultradia.io/terms` are live and content-complete.
- [ ] Confirm GCP project's OAuth consent screen lists Ultradia as the App name, with the correct logo.
- [ ] Add `contacts.readonly` to the OAuth consent screen scopes.
- [ ] Submit the scope-justification text from §3 verbatim.
- [ ] Record the demo video per §4. Upload to YouTube as **unlisted**.
- [ ] Confirm authorized domains include the production domain (`ultradia.io`).
- [ ] Have the GCP project owner email available — Google will email here for clarifications.
- [ ] Reply to clarification emails within 48h. Slow replies = restart.

---

## 6. While we wait

The text-message-history feature (FUB-only) ships **without** any new scope and works today. Use that as the immediate value-add. Once Google verifies us, we flip on the Google Contacts switch and the Six-Touch cards instantly become richer.

---

*Last updated: April 30, 2026 — generated for Peter Moulton (1691inc.com) by Ultradia engineering.*
