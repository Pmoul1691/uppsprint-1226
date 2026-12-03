---
name: Mockup sandbox motion hooks
description: Extracted components can fail when their animation hooks pull an incompatible React runtime into the sandbox.
---

When extracting a component into the mockup sandbox, prefer native browser motion-preference detection over `framer-motion`'s `useReducedMotion` hook.

**Why:** Optimizing that external hook in the sandbox has produced an invalid React-hook dispatcher error even though the production component works normally.

**How to apply:** Keep ordinary React state and effects local to the extracted component. For `prefers-reduced-motion`, read `window.matchMedia("(prefers-reduced-motion: reduce)")` in an effect and subscribe to its `change` event.