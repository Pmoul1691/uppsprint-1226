---
name: Testimonials are DB content + standalone seed scripts hit PROD
description: How testimonials are stored/rendered, why seeding dev never reaches the live site, and why standalone DB scripts write to prod unless forced local.
---

- Testimonials are DB content (collection `db.testimonials`), NOT code. Render surfaces: homepage `WinsSection` (client fetch `GET /api/testimonials`) + the server-side Review/AggregateRating JSON-LD (`seo_meta.build_review_ld` over the SAME featured set, for visible==markup). Admin CRUD manages them; `backend/scripts/seed_testimonials.py` is dev sample data (its own comment: "replace with real ones in /admin").
- DB content does NOT deploy. Dev (local mongod) and prod (Atlas) are separate databases, so seeding dev never reaches ultradia.io. To put a testimonial live: add it via the admin panel ON the live site, or run an insert/seed against the prod DB.
- FOOTGUN (same class as dev-test-harness-env): `db.py` forces `MONGO_URL`→localhost in dev (guard = `frontend/build` dir OR `REPLIT_DEPLOYMENT`). Standalone scripts like `seed_testimonials.py` build their OWN motor client from raw `os.environ["MONGO_URL"]` (the GLOBAL Atlas secret) and do NOT import db.py's guard — so running one from a dev shell WRITES TO PROD. Run such scripts with `MONGO_URL="mongodb://localhost:27017"` forced for dev, or import `db` from `db.py`.

**Why:** seeding Sam's testimonial nearly wrote to prod, and "seeded but not showing" wasted a step (see ordering below).
**How to apply:** any time you seed/insert testimonials or write any standalone DB maintenance script, force `MONGO_URL` local for dev; remember the live site needs a separate prod write.

## Ordering gotcha
- Public `GET /api/testimonials` = `find({is_featured:True}).sort("created_at",-1).limit(6)`. The seed inserts in list order, so the FIRST-listed entry gets the EARLIEST `created_at` and can fall OFF the 6-item limit. An admin-added testimonial (`created_at=now`) surfaces first automatically; to surface a *seeded* one in dev, bump its `created_at`.
