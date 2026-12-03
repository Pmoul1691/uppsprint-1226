# Google sign-in origins

Google sign-in only selects callback and session-return origins from approved
exact origins. `Host` and `X-Forwarded-Host` can select an approved origin but
cannot add one. `X-Forwarded-Proto` cannot downgrade public callbacks to HTTP.

- The approved public domains are shared with `backend/cors_policy.py`, including
  OneDay, Sober Founders, Fulton Grace, and the supported legacy custom domains.
- `PUBLIC_APP_URL` sets the default origin when neither host header is approved.
  Its default is `https://upsprint.io`.
- `GOOGLE_OAUTH_TRUSTED_ORIGINS` optionally adds comma-separated exact origins for
  operator-approved custom domains. Use HTTPS origins with no path, query,
  fragment, credentials, or wildcard. Nondefault ports require an explicit
  entry. Invalid settings fail closed.
- In development only, the exact `REPLIT_DEV_DOMAIN` HTTPS origin and local
  HTTP port 5000 origins are also approved. Other local ports require an explicit
  configuration entry. No wildcard preview-domain trust is granted.

Adding an origin here does not register it with Google or authorize browser
cross-origin requests. Operators must separately configure the provider callback
`<origin>/api/auth/google/callback` and any necessary exact CORS origin.
Do not change provider credentials to add a domain.

The callback revalidates database and session destinations, including older state.
The destination path is still handled by the existing browser handoff; the server
returns to the trusted origin's `/auth/callback`.

Regression checks:

```sh
cd backend
python -m pytest tests/test_google_oauth_origins.py tests/test_oneday_oauth_destination.py tests/test_fulton_grace_host.py -q
```
