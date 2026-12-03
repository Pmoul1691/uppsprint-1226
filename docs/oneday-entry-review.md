# OneDay entry journey review

Review date: November 1, 2026.

Nothing was published. No pricing, guarantee, membership authorization, or RG/Sober sharing policy was changed.

## Application fixes

- Restored a OneDay Admin menu destination for OneDay administrators without granting platform Admin access.
- Kept the existing owner-only dashboard switcher available after leaving OneDay. It renders outside the compact header action row.
- Fixed route changes reusing the app shell without updating its displayed tab. Returning from Today to `/oneday` now renders the OneDay workspace rather than leaving Today beneath the OneDay URL. The shared timer is not remounted.

Main application files: `frontend/src/components/dashboard/Header.jsx` and `frontend/src/components/AppShell.jsx`.

## Verification

| Check | Result |
| --- | --- |
| OneDay member, mentor, administrator, owner, invitation and signup browser cases | 16 passed |
| OneDay public landing and access boundary, desktop and phone | 4 passed |
| Member navigation and Stage 2 regression checks, including RG/Sober privacy cases | 14 passed |
| OneDay staff API permissions | 7 passed |
| OneDay monthly codes, billing preservation and access after personal trial expiry | 18 passed |
| OneDay Google OAuth destinations | 3 passed |
| OneDay scoreboard privacy | 6 passed |
| Targeted real-API magic-link destination, bootstrap and fresh OneDay membership activation | 3 passed |
| Production frontend build | Passed with existing build-tool and source-map warnings |

The production build used a temporary output directory so the running preview retained its preview-only behavior. A 390px public OneDay screenshot also confirmed the headline, Create free account, Sign in, and free-access explanation fit without horizontal clipping. Signed-in screens were verified through the browser fixtures, not the unsigned screenshot browser.

Browser checks use simulated account/API responses. The API cases run against an isolated local database, not production. Email delivery, actual Google authentication, and live camera/audio were not exercised.

The six previously unresolved OneDay browser cases are cleared. This does not mean the whole project suite is green. The other eight cases from the prior review were not cleared by this work.

## Test corrections

The browser tests now follow the shared landing page, current Rooms entry, and current access-code copy. Ordinary OneDay administrator fixtures no longer incorrectly claim platform administrator privileges.

The invitation browser test checks the outgoing email-link destination and then simulates the actual magic-link bootstrap storing a session and returning to that destination. Magic links do not use the Google OAuth callback.

The monthly-code API suite initially had three failures because an unaffiliated member's normal authentication initializes a card-free trial before code redemption. Those tests expected the pre-login `free` storage value. They now compare billing state after normal authentication and before redemption, preserve all Stripe identifiers, and additionally expire the personal trial to confirm complimentary OneDay access remains available.

No assertion was removed to grant access to a nonmember or hide platform administration from the wrong account. No tests were skipped.
