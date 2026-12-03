# Fulton Grace Focus naming audit

This change is preview-only. Nothing was published or deployed.

## Places changed

| Place | Files |
| --- | --- |
| Tenant display name, including existing records on startup | `backend/services/brokerage_programs.py` |
| App header wordmark and browser title | `frontend/src/components/dashboard/Header.jsx` |
| Membership/join fallback display names | `frontend/src/hooks/useFultonGraceMembership.js`, `frontend/src/pages/PartnerJoinPage.jsx` |
| Public program, agent workspace headings, loading and unavailable messages | `frontend/src/pages/PartnerProgramPage.jsx` |
| Public demonstration wordmark, eyebrow, footer and demo banner | `frontend/src/components/fultonGraceDemo/FultonGraceDemo.jsx`, `frontend/src/App.js` |
| Sign-in/create-account headings, back links, organization access line and verified-email explanation | `frontend/src/components/AuthPage.jsx` |
| Magic-link opening and Google/email return loading screens | `frontend/src/components/MagicLinkLandingPage.jsx`, `frontend/src/components/AuthCallback.jsx` |
| Shared loading, logo accessible name and not-found return text | `frontend/src/components/FultonGraceBrand.jsx` |
| Welcome/onboarding fallback names and pending-coaching message | `frontend/src/components/onboarding/FirstRunFlow.jsx`, `frontend/src/components/onboarding/SprintLaunchGuide.jsx` |
| Rooms section heading, room-entry return link and accessible logo names | `frontend/src/components/CoworkingPage.jsx`, `frontend/src/components/RoomJoinPage.jsx` |
| Leadership's member-removal confirmation | `frontend/src/components/FultonGraceMembers.jsx` |
| Partner navigation, footer, Method, Science and How It Works title/description/return links | `frontend/src/components/ultradia/UltradiaNav.jsx`, `frontend/src/components/ultradia/UltradiaFooter.jsx`, `frontend/src/components/ultradia/MethodPage.jsx`, `frontend/src/components/ultradia/SciencePage.jsx`, `frontend/src/components/ultradia/HowItWorksPage.jsx` |
| Book and integration authorization logo accessible names | `frontend/src/components/BookDownloadPage.jsx`, `frontend/src/components/McpAuthorizePage.jsx` |
| Browser title, OG/Twitter name/description/image labels, application name and Apple app name; scoped main-site entry metadata with cleanup | `frontend/src/lib/fultonGraceHost.js`, `frontend/src/components/MetaDescription.jsx`, `frontend/src/App.js`, `backend/services/partner_hosts.py` |
| Installed PWA name and short name | `frontend/public/brands/fulton-grace-manifest.json` |
| Transactional email subjects, sender display names, product text and logo; new-member magic links; sign-in transition text | `backend/emails/service.py`, `backend/routes/magic_link.py`, `backend/services/fulton_grace_brand.py` |
| Agent SMS product text and application-generated START/HELP/check-in/coach replies | `backend/sms/service.py`, `backend/routes/sms.py`, `backend/services/fulton_grace_brand.py` |
| Leadership seat-alert subject/body and explicit tenant context | `backend/services/fulton_grace_access.py` |
| Operator documentation headings and naming rules | `docs/fulton-grace.md`, `docs/fulton-grace-access.md` |

Tests were updated for the new exact name in the host, authentication,
membership, header, bootstrap, Office Hours organization label and browser
scenario expectations. New tests cover message branding, active membership,
other-tenant isolation, main-site email entry destinations, attribution
preservation and restoring the core site's metadata after leaving a tenant page.

## Deliberate exclusions and limits

- “Fulton Grace agents,” “Fulton Grace Leadership” and similar references still
  identify the brokerage. They are not a second product name.
- The logo artwork, navy/orange colors, subdomain, identifiers, email domains,
  feature names, existing Room names and UpSprint attribution are unchanged.
- Sender email addresses and authentication links retain their existing
  verified domains and routing. No provider configuration was changed.
- Shared platform-wide/bulk messages without Fulton Grace tenant context
  retain UpSprint identity. Another partner's notices are not renamed just
  because a recipient also belongs to Fulton Grace.
- External-email Leadership members receive the Fulton Grace product identity
  on explicitly tenant-scoped notices, not on unrelated personal/platform mail.
- Legal consent wording and historical consent records are not rewritten.
  Carrier-generated STOP confirmations are outside the app's templates.
- Previously delivered emails/SMS and device-cached installed-app names do not
  change retroactively. A device may need to refresh or reinstall its PWA.
- Outgoing message verification used mocked providers, not real sends.
- The signed-in app header was covered by tests, not a fresh authenticated
  screenshot. The mobile sign-in screen was visually checked in preview.
