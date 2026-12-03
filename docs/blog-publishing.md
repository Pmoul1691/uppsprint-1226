# Ultradia Blog: Daily Publishing Directions

These are the directions for publishing a full article to the Ultradia blog at
**https://ultradia.io/blog** using the headless publishing API. There is **no**
autonomous server cron. An article is published only when this API is called
(e.g. by Claude, once per day, following the routine below).

Every published post appears automatically:

- in the unified blog index at `https://ultradia.io/blog` (newest-first, merged
  with the curated pillar guides),
- at its own URL `https://ultradia.io/blog/<slug>` with SEO/GEO/AEO
  metadata (title, description, canonical, Open Graph, Twitter card, and
  `BlogPosting` + `BreadcrumbList` JSON-LD), and
- in `https://ultradia.io/sitemap.xml`.

---

## 1. Authentication

All requests send the publishing key as a bearer token:

```
Authorization: Bearer <BLOG_API_KEY>
```

The key is stored as the `BLOG_API_KEY` secret. **Never commit it to the repo or
paste it into a file.** Keep it only where the publisher (Claude) runs. A missing
or wrong key returns `401`.

> Shell convention below: `export BLOG_API_KEY="<the key>"` once per session, then
> the examples reference `$BLOG_API_KEY`.

---

## 2. Endpoint

```
POST https://ultradia.io/api/external/posts
Content-Type: application/json
Authorization: Bearer $BLOG_API_KEY
```

(The dual-auth `POST https://ultradia.io/api/posts` accepts the same key and the
same body. Either path works. Use `/api/external/posts`.)

### Request body

| Field                | Type                   | Required | Notes |
|----------------------|------------------------|----------|-------|
| `title`              | string                 | yes      | Article headline. The slug is derived from this. |
| `body`               | string (Markdown)      | yes      | The **full** article in CommonMark. Headings (`##`), lists, links, blockquotes, tables, bold/italic, code all render. Raw HTML is escaped (not rendered) for safety. |
| `excerpt`            | string                 | strongly recommended | 1–2 sentence answer-first summary. Used for the meta description, the blog-card teaser, and the on-page intro box. If omitted, the description falls back to the start of the body. |
| `tags`               | array **or** comma-string | optional | e.g. `["focus","ultradian"]` or `"focus, ultradian"`. Shown as chips on the card and article. |
| `featured_image_url` | string (absolute URL)  | optional | Used as the Open Graph / Twitter image and shown at the top of the article. Prefer an absolute `https://ultradia.io/...` URL. |
| `status`             | `"published"` \| `"draft"` | optional | Defaults to `"published"`. Use `"draft"` to stage without going live. |
| `published_at`       | ISO-8601 string        | optional | Defaults to now (UTC). Drives sort order and the displayed date. |
| `author`             | string                 | optional | Defaults to `"Pete Moulton"`. |

### Response: `201 Created`

```json
{
  "id": "post_xxxxxxxx",
  "slug": "how-to-protect-deep-work-time",
  "public_url": "https://ultradia.io/blog/how-to-protect-deep-work-time",
  "status": "published"
}
```

The `slug` is generated from the title and made **unique** automatically. If a
slug already exists, a numeric suffix is appended (`...-2`, `...-3`).

---

## 3. Daily routine (recommended)

1. **Write the article** as Markdown. See the structure guidance in §5.
2. **Publish** with a `POST` (see §4).
3. **Confirm** it is live:
   - `GET https://ultradia.io/api/external/posts` (auth) lists recent posts
     including drafts, or
   - open the `public_url` from the response, or
   - `GET https://ultradia.io/api/posts/by-slug/<slug>` (public) returns the
     post with the rendered `body_html`.

### Idempotency / avoiding duplicates

- Re-running the same `POST` creates a **new** post with a new suffixed slug.
  it does **not** update the previous one. Post each article **once**.
- Before publishing, you may `GET /api/external/posts` and check whether today's
  title/topic already exists to avoid accidental doubles.
- The publisher key does not update an existing post. To stage and review first,
  keep the draft local or use the admin CMS, which can update the same `post_id`.
  Do not POST a draft and then POST the final version. That creates two records.

---

## 4. Examples

### Publish a full article

```bash
curl -sS -X POST https://ultradia.io/api/external/posts \
  -H "Authorization: Bearer $BLOG_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "How to Protect Deep Work Time Without Annoying Your Team",
    "excerpt": "Block 90-minute focus windows, signal them clearly, and batch shallow work around them. Here is the exact system.",
    "tags": ["deep work", "focus", "ultradian"],
    "featured_image_url": "https://ultradia.io/og-image.png",
    "body": "## The short answer\n\nProtect focus in **90-minute** blocks that match your natural ultradian rhythm, make them visible to your team, and batch messages/meetings into the gaps.\n\n## Why 90 minutes\n\nYour brain cycles through roughly 90-minute waves of higher and lower alertness...\n\n- Pick one block in your peak window\n- Put it on the shared calendar as busy\n- Turn off notifications for the block\n\n## Make it visible\n\nThe trick is not silence. It is *predictability*...\n\n> Focus is a team sport: protect yours, respect theirs.\n"
  }'
```

### Keep a draft local, then publish once

```bash
# Review tomorrow-post.json locally, then make one publishing request.
curl -sS -X POST https://ultradia.io/api/external/posts \
  -H "Authorization: Bearer $BLOG_API_KEY" -H "Content-Type: application/json" \
  --data-binary @tomorrow-post.json
```

### Confirm what is live

```bash
# Authenticated: recent posts incl. drafts
curl -sS https://ultradia.io/api/external/posts -H "Authorization: Bearer $BLOG_API_KEY"

# Public: one post with rendered HTML
curl -sS https://ultradia.io/api/posts/by-slug/how-to-protect-deep-work-time
```

---

## 5. Writing for SEO / GEO / AEO (what makes these posts rank + get cited)

Each dynamic post already emits clean metadata and JSON-LD, but the **content**
does the heavy lifting. For every article:

- **Answer-first.** Open with a 1–3 sentence direct answer (also put it in
  `excerpt`). Answer-engines and AI overviews quote this.
- **One clear `# topic`** expressed in the `title`; use `##`/`###` for a logical
  outline so the structure is machine-readable.
- **Be specific and factual.** Concrete numbers, steps, and named concepts.
  Attribute claims/stats to a source inline when you can.
- **Cover the question fully.** Write a self-contained guide, not a
  teaser. Include a short FAQ-style section (`## Frequently asked questions`
  with `### question` + answer) when natural; it maps well to answer engines.
- **Use lists and tables** for real steps or comparisons. Do not force every
  idea into three items.
- **Internal relevance.** Reference Ultradia concepts (ultradian rhythm,
  90-minute sprints, coworking rooms, deep work) where they genuinely fit.
- **Strong `excerpt` + `featured_image_url`** so the social/link preview and the
  blog card look intentional.

### Suggested body skeleton

```markdown
## The short answer
<1–3 sentence direct answer; mirror this in `excerpt`>

## <Why this matters / the mechanism>
<context, the science, the stakes>

## <The method, step by step>
1. ...
2. ...
3. ...

## <Common mistakes / edge cases>
- ...

## Frequently asked questions
### <question>
<answer>

<End on the article's last useful point. Do not add a recap that only repeats
the introduction, and do not force a product nudge.>
```

---

## 6. Quick reference

- Publish: `POST /api/external/posts` (Bearer `BLOG_API_KEY`) → `201 {id, slug, public_url, status}`
- List (incl. drafts): `GET /api/external/posts` (Bearer)
- Public read: `GET /api/posts/by-slug/<slug>` → includes `body_html`
- Public list: `GET /api/posts?type=blog&limit=100`
- Live article: `https://ultradia.io/blog/<slug>`
- Index: `https://ultradia.io/blog` · Sitemap: `https://ultradia.io/sitemap.xml`
- `status` defaults to `published`. Each POST creates a new post with a unique
  slug, so publish each article once.

## 7. Peter voice check

Before publishing:

- Remove em dashes and double-hyphen sentence breaks.
- Cut generic setup, tidy recap endings, and empty hype.
- Keep numbers, claims, and citations exactly as sourced.
- Use three-part lists only when the material is genuinely a three-step sequence.
- End when the useful point is made.
