---
name: Publishing image-size limit
description: How oversized development caches can prevent an otherwise successful Replit publish.
---

Replit publishing can fail after the application build succeeds because the total deployment image layers exceed the 8 GiB limit; production continues serving the prior successful build.

**Why:** Local compiler and package caches can grow to several GiB even though they are not needed for the production application.

**How to apply:** Inspect recent deployment-build logs before changing code. If the size limit is the cause, measure the workspace and ask for consent before deleting only regenerable caches. Preserve source, user assets, Git history, database data, and `.cache/replit` runtime/toolchain metadata. Broad root-level `.cache` deletion inside the publish build can produce a successful build whose final VM has no language runtime; target known caches such as `frontend/node_modules/.cache` instead. Verify the development preview after cleanup and avoid rebuilding large development caches before publishing.