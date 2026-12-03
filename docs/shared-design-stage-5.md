# Stage 5: UpSprint public design and final verification

Workspace only. Nothing was published or republished.

## Scope

The homepage, pricing, features and blog presentation consume the shared design
tokens, typography and action roles. Public navigation, footer and article
states use the same foundation. Inter Tight and Inter load in both the CRA
application and the prerendered marketing island.

Original public wording, prices, route destinations, metadata, schema, click
handlers, API calls and analytics are protected. Existing founder and product
imagery remain. No backend application, route, auth, account, billing, Stripe,
SMS, MCP or authorization implementation is changed.

The held cross-tab Sprint change and the superseded Fulton Grace job were not
applied. The unrelated earlier Sprint Room behavior and Your people requests
were not added to this migration.

## Verification

| Check | Result |
| --- | --- |
| Before/after public text and navigation contract | Passed for `/`, `/pricing`, `/features` and `/blog` |
| First full frontend run | 150 suites, 763 tests and one snapshot passed |
| Final full frontend run after typography corrections | Pending |
| Backend sign-in, billing, access, privacy and SEO regressions | 180 passed, 26 warnings |
| Marketing build | Initial build passed; final build pending |
| Full marketing browser suite | Pending final run |
| Release browser checks | Pending |
| Shared-host and workspace navigation checks | Pending |
| OneDay role browser checks | Pending |
| Actual prerender, hydration, metadata and light/dark parity | Pending |
| Four-host authorized browser and local-media matrix | Pending |
| Optimized CRA build outside `frontend/build` | Pending |

The first marketing browser run was intentionally stopped for the remaining
typography and primary-action corrections. It is not counted as a completed
passing run. Final results below will supersede the preliminary runs.

The backend run includes the previously configured sign-in and billing suites.
Their old workflow-status labels are not evidence about this run: the selected
tests actually passed against the isolated local harness.

## Browser evidence and safety

The final matrix uses each exact hostname in Chromium, routed to workspace
assets and an isolated local API. It does not request or modify the published
sites. Normal signed synthetic sessions are verified by the real auth endpoint;
there is no application auth bypass or mocked `/auth/me`.

Returning-member fixtures contain completed history from the previous day.
Commitments are created through the actual UI and API, and Sprints are started
through Today. Results are captured from the existing in-place panel.

Private Room evidence uses two Chromium processes, a real local LiveKit server
and synthetic cameras. Increasing native decoded-video counters and actual
participant tiles prove the two-account connection. Anonymous private reads are
refused. Provider credentials are stripped, recordings remain empty and each
disposable test database and SFU are removed.

Local media does not prove physical cameras or microphones, hosted TURN or
restrictive networks. These checks do not send real email or exercise a real
Google provider exchange, checkout charge, SMS delivery or physical phone
installation. Existing regression coverage protects those unchanged boundaries.

The prerender check serves generated marketing files directly. It checks
unhydrated HTML/CSS, actual React attachment, the working pricing-period
control, stable metadata and light/dark tokens. It does not substitute the CRA
development page for prerendered evidence.

## Rollback

Before-stage code reference: `uniform-design-stage-5-before`.
After-stage code reference: pending final verification.

These named code references supplement automatic workspace checkpoints. No
manual database snapshot or production rollback is claimed.
