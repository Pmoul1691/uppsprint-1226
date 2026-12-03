---
name: Video (and other) artifacts unsupported in this repl
description: This project can only host mockup-sandbox artifacts; animated-video / slides / web-app artifact builds must happen in a NEW project.
---

# Video-js (and non-mockup) artifacts can't be built in this repl

`.local/skills/video-js/SKILL.md` is present and reads as if you can build an
animated explainer/product-tour video here — **but you can't.** This project's
`artifacts` skill restricts `createArtifact()` to `artifactType: "mockup-sandbox"`
only. There is no video scaffold on disk (`src/lib/video/hooks.ts`,
`VideoTemplate.tsx`, `scripts/validate-recording.sh`, `npm run dev:client` do not
exist) and you cannot create one.

**Why:** the video-js skill being available is misleading — skill presence ≠ artifact
support. Delegating a video build to a DESIGN subagent here would waste a full
subagent run before it discovers the block.

**How to apply:** When the user asks for an animated/explainer/product-tour **video**
(or slides / a separate web app), don't delegate the video-js build in this repl.
Tell them it needs a **new project**, and offer alternatives: (a) write a build-ready
brief they take to a new project, (b) build an animated hero *section* directly in the
real app with framer-motion (in-page, not an exportable file), or (c) a storyboard.
A delivered brief for the standard 6-feature landing tour lives at
`docs/ultradia-explainer-video-brief.md`.
