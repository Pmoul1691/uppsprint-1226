---
name: Deploy platform-side incidents (Bundle hang / push-phase failure)
description: Two signatures of Replit-side deployment failures (stuck Bundle, retrying image-layer pushes) and how to tell them from a real code/config problem before wasting time.
---

# Publish stuck at "Bundle"

The "Bundle" step packages the workspace files BEFORE the build runs, so a hang
there means no build ever registers in the pipeline.

**Diagnose before hunting for repo bloat:**
- `listDeploymentBuilds()` — if NO new build appears (newest is hours old) while
  the UI still shows "publishing", the request never reached the build pipeline;
  it's stuck in the pre-build Bundle/upload phase, not in a slow build.
- Size audit: `du -sh` only the non-gitignored tree (Bundle respects `.gitignore`).
  Exclude `node_modules` + `backend/.mongodata` (both ignored). Ultradia's
  bundle-relevant tree is small (~tens of MB); `du -sh ./*` times out only because
  it walks the ignored node_modules/.mongodata, which are NOT bundled.

**Why:** It's tempting to blame bundle size, but a small bundle that published fine
multiple times the same day (each ~5–12 min) cannot suddenly take an hour — that's
the Bundle/publish service itself, which the agent cannot fix or force through.

**How to apply / resolution:** The agent cannot cancel a publish, click Publish, or
push the platform bundler through (all UI- or platform-internal). Tell the user:
cancel the stuck publish → fully reload the workspace tab (stuck state is
client-side) → re-click Publish (re-arm with `suggestDeploy`). If it still stalls at
Bundle, it's a Replit incident → status.replit.com / support. The live site keeps
serving the prior successful build meanwhile, so nothing is down.

# Sibling signature: promote/push-phase failure (clean build, layers retry)

A deploy can also get past Bundle, build cleanly, then fail in the **push/promote
phase**. Pull logs with `getDeploymentBuild(buildId)` (errors are at the END; the
log is few "lines" but each line embeds many newlines, so the agent's stdout
truncates the tail — fetch `logs.slice(-12)` and grep the whole array).

**Infra-incident signature (NOT a code problem):**
- Build phase succeeds: both frontend builds compile (only the benign ESLint-plugin
  notice + the pre-existing `@mediapipe/tasks-vision` source-map warning).
- Near the top: `Security scan skipped: connection lost`.
- The deployer retries `Pushing pid1 binary layer / hosting layer / Repl layer`
  multiple times with long (~15–20 min) stalls between rounds, then fails.
- Total duration wildly abnormal (e.g. ~70 min vs the usual 5–12), and there is NO
  compile error, NO health-check/startup-probe failure, NO OOM, NO non-zero exit.

**Why:** repeated layer-push retries + `connection lost` = the deployer can't push
the image to the registry — Replit infra, not the app. Don't chase a `GET /` probe
or app crash; the app never started.

**How to apply / resolution:** same as the Bundle hang — retry the publish (transient
pushes usually clear), check status.replit.com, and if it persists give Replit
support the failing build ID. No in-repo fix.

# Sibling signature: promote / health-check timeout (build OK → "Waiting for deployment to be ready" → failed)

A publish can get all the way PAST build and image-push, create the VM, then fail
because the app never passes the startup probe. `getDeploymentBuild(id)` tail shows:
both frontend builds compile ("build folder is ready to be deployed"), layers push
cleanly, `Security Scan Complete` (NOT "skipped: connection lost"), `Virtual machine
created`, then `Waiting for deployment to be ready` — and that is the LAST line, with
`status: failed`. The user sees a "blank screen / no error message" because nothing
failed to compile.

**This is the PROMOTE phase, not the build.** For an HTTP `vm`/autoscale deploy the
deployer probes `GET /` for a 200 within a timeout; if the app crash-loops, returns
non-200 on `/`, binds wrong host/port, or just boots too slowly, promote fails and the
PREVIOUS successful build keeps serving (so the live site is NOT down — confirm with
`getDeploymentInfo` → `hasSuccessfulBuild:true`).

**Telling transient-infra from a real code fault:**
- `fetchDeploymentLogs` returns "No deployment logs found" for the failed attempt —
  expected, because a build that never promoted leaves no retained runtime log stream
  (the runtime stream scopes to the live/old deployment). Empty logs are NOT evidence
  of a code bug; don't keep re-querying.
- If the SAME backend promoted fine hours earlier and the only change since is
  frontend/static, a backend startup-probe failure cannot be your change → transient.
- Sanity-check the startup path is non-blocking (Ultradia: create_db_indexes /
  seed_public_rooms / all bg loops are `asyncio.create_task` fire-and-forget, and
  `GET /` serves static index.html needing no DB) so a slow Atlas can't stall the probe.

**Resolution:** retry the publish (transient promote timeouts usually clear on the next
attempt); if it keeps failing at "Waiting for deployment to be ready", check
status.replit.com and give support the failing build ID. No in-repo fix when startup is
already non-blocking and the same artifact promoted before.
