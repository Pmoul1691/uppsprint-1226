# Fulton Grace sign-in and review status

Date: November 30, 2026. Workspace only. Nothing published.

## Sign-in changes

- Saved browser credentials are no longer deleted after a temporary API error,
  rate limit or network failure. Actual authentication rejection still requires
  sign-in unless a valid backup session can be recovered.
- On the exact Fulton Grace host, the existing one-use sign-in handoff also
  stores a host-only, Secure, HttpOnly, SameSite=Lax backup cookie.
- A same-origin POST can restore the original JWT from that cookie. It checks
  signature, expiry, account existence and the existing Fulton Grace access
  resolver. It does not renew the expiry or mint another session.
- Normal mutation routes still require their existing credentials. This does
  not make JWT cookies a new general-purpose write credential.
- Other hosts do not use this new recovery flow. The shared frontend change
  preserves saved tokens on temporary failures for all hosts.
- No Google scopes, membership rules, roles, billing, secrets or session
  lifetimes were changed.

The two code defects were reproduced in tests. They are not proof of the
specific historical trigger in Pete's browser. No authenticated production
browser or secret-rotation audit was available. If no valid cookie or saved
token remains, signing in again is necessary. A cookie cannot restore an
already expired session.

## Verification

| Check | Result |
| --- | --- |
| Full frontend suite | 154 suites, 813 tests, 1 snapshot passed |
| Auth, handoff, FG domain access and OAuth-origin backend checks | 202 passed |
| Compiled-app FG recovery, 1280px and 390px | 2 passed; reaches Today initially, after reload, and in a new tab |
| Release browser checks against the compiled app | 20 passed |
| CRA production build | Passed, isolated output under generated-artifacts/fg-signin/build |
| Marketing production build | Passed |
| FG Room, reflection links/history, magic-link and existing billing regression checks | 58 passed |
| Real two-browser local FG Room media run | Passed on standalone rerun |
| Real owner and verified work-email Google accounts | Not available; not verified |
| Published production behavior after these changes | Not verified; publishing forbidden |

The built-app recovery browser checks use explicit API fixtures. The backend
checks use the actual local HTTP application, disposable databases and a
throwaway signing key. They are separate checks, not a real Google consent flow.
The screenshot tool confirmed the signed-out phone entry renders; it cannot
verify signed-in UI. Authenticated browser screenshots are retained by the
compiled-app tests.

Follow-up verification: the two compiled-app recovery tests were extended to
open a second tab in the same browser context with no saved token. Both passed
at 1280px and 390px. These remain fixture-based checks, not real Google account
verification. Only the browser tests and this report changed in that follow-up;
the earlier product build and full-suite results above were not rerun.

## Room and notes investigation

The existing local media check creates a new Fulton Grace private Room using
the real API, follows its join destination with the owner and invited member,
and measures increasing remote video decode counters and outgoing audio
packets. It passed at 1280px and 390px, including camera toggles, peer departure
and ending the Room. It uses simulated camera/microphone devices and a local
SFU, not real phones, real agent accounts or the hosted network. No invitation
email or recording was sent.

The first run failed with a local connection reset during the second join.
A standalone rerun passed without any product code change. Do not erase that
failure or claim the historical "not found" report was reproduced.

No Room behavior was changed. The current new-Room case did not return
"not found". The precise historical failing URL/account state remains unknown.

The existing post-Sprint notes ledger passed a new HTTP check for saving two
notes, reading them in new requests newest-first, editing without duplicates,
and refusing disclosure to another member, mentor or leadership account.
The initial test assertion incorrectly expected an internal event ID in the
public response; it was corrected to the existing reflection-ID contract.
No notes behavior was changed. This verifies Sprint check-in notes, not a
different unspecified notes-history surface.

## Queue blocker

Task #254, Show confirmed mentor bookings without exposing meeting details,
is Ready in a separate task workspace. Its implementation and test report are
not present in this checkout or the task-description response. The main
workspace cannot establish its passing evidence or safely apply it from that
description alone.

The documented review flow is to open the Ready task, inspect its work log,
test results and preview, and, only if satisfactory, select
**Apply changes to main version**. This is not publishing.

Per the requested order, later Meet-style Room work, mentor follow-ups, stale
card reconciliation and R0 have not been started during this pass. Today
redesign, shared Room controls and Your people remain held. R1 through R9
remain review-and-plan only after R0, followed by explicit owner approval
before implementation.

Restore point before edits: `fg-signin-before`.
