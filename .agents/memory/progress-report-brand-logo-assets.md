---
name: Progress-report brand logo assets
description: Safe storage and delivery rules for facilitator and organization report logos.
---

Use the `replit-object-storage` package (imported as `replit.object_storage`) for uploaded report-brand logos. Store only object metadata in Mongo.

**Why:** Progress-report emails need a publicly retrievable image, while upload and branding-management permissions must stay team-scoped. App Storage itself should not be exposed directly, and retaining image bytes in the database would make report data unnecessarily heavy.

**How to apply:** Validate and normalize only static raster images before storage. Serve them through an opaque, immutable public app URL that email clients can load. The public image URL is intentional; the random asset identifier is not authorization, so never use it for non-image or sensitive content. Keep upload, replacement, and brand-profile updates behind the existing facilitator/organization authorization rules. Preserve old assets because report snapshots may still reference them.