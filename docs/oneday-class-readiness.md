# OneDay class readiness

## Class entry

Use **https://oneday.upsprint.io/oneday**.

1. Sign in with Google or email.
2. Free OneDay member access is granted automatically. No access code is needed.
3. OneDay Founders opens its Room entry.
4. Name the work and choose Join the Room. Camera and microphone start off.

Anyone with the OneDay link can sign in and join, including a forwarded link.
Normal authentication remains required. OneDay's separate workflow is retained;
it is not replaced with the main UpSprint Today screen.

The automatic Room welcome appears once per browser-tab member session, not
after each navigation or refresh. It does not replace an existing active Room.
Members can dismiss it and reopen OneDay Founders from the workspace.

## Access and privacy

- Newly enrolled people receive ordinary member access only.
- Everyone sees the same OneDay work experience. Mentor/admin landing pages,
  invitation tools, code displays, and staff navigation are not rendered there.
- Existing staff permissions remain protected by backend authorization.
- Inactive/revoked membership is not automatically reactivated.
- Free OneDay entitlement survives personal trial expiry. Existing paid
  subscriptions are not canceled, changed, or silently made free.
- Legacy invitation/code APIs remain protected for compatibility. They are not
  part of the new entry path. Do not distribute the earlier monthly codes.
- OneDay Founders remains membership-gated, not anonymous public video access.

## Capacity and external checks

The organizer confirmed founders will sign up at different times.
The shared Live Room system has 25 participants per instance with overflow
instances; it is not a single 65-person video meeting. Scheduled/private Rooms
have a separate 30-participant limit.

Email sign-in retains the security limit of 20 magic-link requests per connection
IP per 15-minute window. Prefer Google sign-in or stagger email sign-ins if many
participants share a network. Do not weaken the security limit for a class.

The live landing, authentication shell, and API health responded successfully
during the earlier review. A read-only LiveKit room-list call succeeded; it did
not create or join a Room.

Browser checks simulate API responses. Local API tests verify membership and
billing against an isolated database. Neither proves real Google authentication,
email delivery, or mutual live audio/video.

Before class, publish the approved build and rehearse with consenting real
participants: fresh signup, free access, a first Commitment, Room entry, shared
intention visibility, audio/video, and a saved Sprint result.

Nothing was published as part of these preparations.

## Latest automated verification

- 23 OneDay member/authentication browser checks passed, including code-free
  Google/email return, automatic enrollment, error/retry behavior, desktop/phone
  shared-workspace checks for all roles, and retained main-UpSprint admin access.
- 9 OneDay public-page/optional-quiz checks passed.
- 3 core Sprint browser checks passed, including shared intentions/results and
  a new signup reaching its first Sprint and Circle prompt.
- 26 OneDay API checks passed, including concurrent enrollment, trial-expired
  free access, unchanged paid billing, no privilege escalation, revoked-access
  denial, and retained legacy staff/code authorization.
- The production frontend build passed. Existing source-map and build-tool
  warnings remain. Output was isolated from the running development app.
- The phone landing page was visually checked with the new code-free wording.

Some obsolete invitation/code UI assertions failed on the first run. They were
replaced with checks for the approved code-free journey; corrected checks passed.
