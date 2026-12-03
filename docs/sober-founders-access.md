# Sober Founders

Sober Founders is the renamed Sober Productivity Group workspace. Its existing
organization identifier and joining path are retained so invitations, memberships,
and shared Commitments continue to work:

`/group-spaces/group_space_sober-productivity-group`

## Dedicated address

The prepared address is **https://soberfounders.upsprint.io**. It is not ready to
share until its domain setup is verified and the updated application is published.

The root address first shows the dedicated Sober Founders welcome page, not
the generic UpSprint homepage or an automatic sign-in redirect. It leads with
the supplied logo, “Sprint alongside other Sober Founders,” free Pro access,
and one primary “Join the Sober Founders Room” action. `/sober-founders` is a
direct preview/alternate link to the same page.

The welcome includes “Built as a gift for the members of Sober Founders” and
the same Sprint Room demonstration used on the UpSprint homepage, on the right
on desktop and below the main action on phones. The preview is explicitly
illustrative rather than a claim of current member attendance.

The primary action takes signed-out visitors to branded signup and signed-in
members to the existing workspace and Room entry. Sign-in and signup use Sober
Founders wording and no trial/promo-code pitch. Authentication preserves the
workspace destination, including lapsed accounts that need to join before
receiving complimentary Pro. Merely viewing the public welcome page does not
enroll anyone or expose member information.

Email links continue to use the fixed configured public email origin. The
approved Sober Founders destination receives its session through an HTTPS
fragment handoff, which the callback removes before proceeding. Tokens are not
added to the handoff's HTTP query or access logs. Other domains are not implicitly
trusted.

### Operator setup

1. In Replit Publishing's domain settings, connect
   `soberfounders.upsprint.io` to this existing application.
2. Add exactly the DNS records Replit provides at the DNS provider for
   `upsprint.io`. Wait for domain/TLS verification.
3. In the existing Google OAuth client's authorized redirect URIs, add:
   `https://soberfounders.upsprint.io/api/auth/google/callback`.
4. Publish the updated application.
5. Try an actual fresh email signup and Google signup through the new address,
   join Sober Founders, and verify free Pro access after reload.

No DNS, Google console, or publishing changes were made by the agent.

### Subdomain checks

- 63 targeted backend checks passed for magic-link authentication, exact trusted
  origins, and group access/privacy.
- Phone email entry and desktop Google entry passed in local browser fixtures,
  including joining, an expired-account checkout bypass limited to the joining
  destination, and persistence after reload.
- Direct backend checks returned a workspace redirect for the Sober Founders
  root and the normal homepage for the main UpSprint root.
- Real provider login and public DNS/TLS remain unverified until operator setup.
- Production frontend build passed. The Sober Founders phone signup screen was
  visually checked with its free-access wording and no pricing/promo pitch.

### Logo and Room entry checks

Dedicated landing checks also cover phone email signup, desktop Google signup,
existing-member entry, readable logo loading, no horizontal overflow, and the
production server bypassing the generic marketing homepage only for exact
partner hosts. Main UpSprint and OneDay routing are unchanged.

- 27 group-space and Live Room API checks passed, including OneDay boundaries,
  private Sober Room visibility, and nonmember/removed/archived access denial.
- 11 component checks passed, including account-scoped opening, dismissal, and
  preserving another active Room.
- Four browser checks passed: email and Google signup on the Sober subdomain,
  automatic enrollment and branded Room entry with camera off, plus desktop and
  phone joining through the old main-site link.
- Production frontend build passed. The supplied logo served as an image and the
  branded phone signup screen was visually verified.
- The video transport and real provider authentication were not exercised by
  these fixture-based browser checks. A real multi-person rehearsal remains
  necessary after domain setup and publishing.

## Member experience

- Sign in normally with Google or email.
- On the Sober Founders subdomain, signing in joins the workspace automatically.
  The signup screen explains that members can see the person's name and only
  Commitments they choose to share. Old main-site links retain the explicit
  **Join Sober Founders free** action.
- The private **Sober Founders** Room entry opens automatically. Name the work
  and tap **Join the Room**. Camera and microphone start off; the existing
  75-minute focus / 15-minute recovery timer is unchanged.
- Pro access is included with no expiration, for existing and future members.
- Only Commitments explicitly shared for the week are visible to peers.
- Joining does not grant staff permissions or restore removed memberships.

The supplied Sober Founders phoenix logo is used on authentication, joining,
workspace, and Room entry surfaces. The Room is always available to active Sober
Founders members, is omitted from public room previews, and is not visible to
unrelated OneDay members. It reuses LiveKit capacity/overflow behavior.

Closing the Room entry is respected through reloads. An active or restored Room
is not replaced. A visible **Open Sober Founders Room** action remains available.
The auto-open marker is account-scoped and cleared on explicit logout.

Existing paid Stripe subscriptions are not canceled or rewritten automatically.

## Applying the change

The existing startup provisioning process updates the active Sober workspace in
place to the new name and enables its complimentary Pro entitlement. Existing
members receive effective Pro access through the shared membership-based access
resolver, without changing their personal billing records. Archived organizations
are not reactivated.

Expired-trial members can still reach the workspace list and joining endpoint.
After joining, the app refreshes effective account access before opening the
workday, rather than sending a newly complimentary member to checkout.

Nothing was published as part of this change. Publishing is needed to apply the
new code and startup configuration to the live site.

## Verification

- 97 API/access tests passed across group workspaces, Pro entitlements, and
  workspace trials.
- 9 workspace component tests passed.
- Three targeted browser cases passed: desktop joining, phone joining, and
  preserving the destination through sign-in. These use local API fixtures.
- The desktop case timed out during the initial parallel browser run and passed
  in isolation.
- Production frontend build passed with the existing build-tool/source-map
  warnings. Output was isolated from the preview server.
- Signed-out phone entry was visually checked; the authenticated workspace was
  exercised by the fixture-based browser cases above.
