---
name: DnD mobile scroll-vs-drag
description: How to make an @dnd-kit draggable list scrollable on mobile while keeping press-and-hold to drag.
---

# @dnd-kit touch lists: scroll vs drag

**Rule:** For a draggable list that must also scroll on touch, split the sensors —
`MouseSensor({activationConstraint:{distance}})` for mouse + `TouchSensor({activationConstraint:{delay,tolerance}})`
for touch. Do **NOT** use `PointerSensor` on a scrollable touch list. And never set
`touch-action: none` on a card at rest — set it to `pan-y` (or leave default) at rest and
only `"none"` while `isDragging`.

**Why:** The Focus-page commitments list couldn't be scrolled on mobile — every card used
`PointerSensor({distance:5})` **plus** a `TouchSensor({delay:200})`, and the card style hard-set
`touchAction:"none"`. `PointerSensor` also handles touch events and activates a drag after only a
few px of movement with **no delay**, so a scroll swipe was grabbed as a drag before the
TouchSensor's 200ms delay ever mattered. Separately, `touch-action:none` on the resting card told
the browser to disable native scrolling over every card entirely. Splitting to MouseSensor (mouse
only) + TouchSensor (touch only, with delay) means a quick swipe scrolls and a deliberate
press-and-hold drags; `pan-y` at rest restores native vertical scroll, and dnd-kit suppresses scroll
itself once the drag is active.

**How to apply:** The focus list sensors live in `useFocusState.js` (`dndSensors`); the card
`touch-action` lives in `DndPrimitives.jsx` (`DraggableCommitment` style). Trade-off: dropping
PointerSensor loses stylus/pen drag (pen is pointer-only) — acceptable for this UX. If press-and-hold
feels finicky on real devices, bump TouchSensor `tolerance` ~5→8-10px. The SAME latent bug likely
exists in other drag contexts that use PointerSensor / `touch-action:none` (e.g. `SprintRoomContext.jsx`,
`BulkImportModal.jsx`) — fix them the same way only if reported.

Interactive controls inside a draggable card must stop both `touchstart` and `pointerdown`
propagation. The dnd-kit `TouchSensor` activates from `touchstart`, so a pointer-only guard still
lets a held tap on a button become a drag before the button's click fires.
