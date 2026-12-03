# Stage 2 release checks

## Publish gate

The configured publishing build runs `npm run test:stage2` before either
production frontend build. A failed browser check stops that build. Updating
this configuration does not publish the application.

The gate includes:

- RG Group entry, Sprint launch, and no implicit sharing, at desktop and phone widths.
- Sober Productivity Group link joining, retry, reload, and restricted RG access.
- Room navigation and week-scoped, opt-in Commitment sharing.
- Today's visible Join, Create, and solo controls, plus Commitment completion.
- Two isolated browser contexts in one simulated Room. Both post intentions,
  see both lines, record different results, and see both results afterward.
- A simulated brand-new Google signup, its first daily-plan Sprint, a saved
  Done result, and the first Circle matching prompt without an existing roster.

The browser tests use stateful API fixtures and an inert LiveKit transport.
They verify the rendered client workflow, not actual Google authentication,
camera/audio transport, or real email delivery. The local backend tests
complement these checks with real HTTP requests and disposable Mongo data,
including two authenticated Room members reading each other's results.

## Preview rehearsal

On Today, a platform admin can enable the clearly labeled preview-only
five-minute daily-plan Sprint setting. It is off by default.

- New daily-plan solo Sprints use five minutes of focus.
- New daily-plan shared Sprints use one immediately joinable test Room per
  authorized scope. Participants share its clock.
- Recovery remains fifteen minutes.
- Existing Sprints and the normal Room schedule are unchanged.
- Turning it off returns new daily-plan Sprints to seventy-five minutes.
- This is not an override for every legacy or externally scheduled Room.

The API checks both `REPLIT_DEPLOYMENT` and the presence of `frontend/build`
on every setting read/write. Either signal disables rehearsal durations.
Preview Room joins also fail closed on those production signals. The compiled
production solo timer ignores the preview marker and uses seventy-five minutes.
The setting does not change Room membership or Commitment-sharing authorization.

Keep verification builds outside `frontend/build` so they do not deliberately
disable preview-only controls. For example:

```sh
cd frontend
BUILD_PATH=/tmp/upsprint-verification-build CI=true npm run build
```

## Local checks

```sh
cd frontend
npm run test:stage2
CI=true npm test -- --watchAll=false --runInBand
npm run test:authenticated
npm run test:marketing
```

```sh
cd backend
env -u MONGO_URL python -m pytest \
  tests/test_circle_layer.py tests/test_sprint_days.py \
  tests/test_preview_sprints.py tests/test_group_spaces.py \
  tests/test_profile_completion.py -q
```

The backend harness forces loopback Mongo, creates a disposable database, and
removes outbound provider credentials from its server subprocess. Do not run
legacy standalone test scripts against production services.
