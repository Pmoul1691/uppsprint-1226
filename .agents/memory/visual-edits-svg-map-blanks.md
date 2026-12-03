---
name: visual-edits dev plugin breaks dynamic children in special elements
description: Why dynamic JSX children inside SVG, style tags, native selects and tables fail in dev and instrumented tests.
---

# visual-edits instrumentation breaks special-element expressions (DEV ONLY)

Dynamic option arrays inside native selects have the same problem in instrumented tests. Use static option children for fixed enumerations.

**Why:** the wrapper becomes a foreign child of the select, so its options are not registered and the selected value stays empty even with explicit option values.

**How to apply:** use static option children for fixed choices. For genuinely dynamic options, create the select and option tree with React.createElement so instrumentation cannot insert foreign child wrappers. Verify actual selected values in dev and tests, not only surrounding text.

In dev (craco dev server), `frontend/craco.config.js` enables a "visual-edits"
system (`frontend/plugins/visual-edits/babel-metadata-plugin.js`, gated on
`enableVisualEdits = NODE_ENV !== "production"`). Its
`wrapDynamicExpressionChildren` wraps EVERY non-static `{expression}` *child* of a
lowercase JSX element in `<span data-ve-dynamic x-excluded style="display:contents">`.

In HTML, `display:contents` is layout-neutral, so wrapped lists render normally.
But inside an `<svg>`, that foreign HTML `<span>` computes to a non-rendering box
(getComputedStyle → `display:none`), so its SVG children (paths/groups/text) sit in
the DOM with correct SVG namespace + valid geometry yet **never paint**.

The same wrapper also makes `<style>{cssString}</style>` invalid: the style tag
contains a literal HTML span instead of CSS text, so none of that component's
styles apply in the dev preview.

**Symptom:** inline-SVG content built with `{items.map(() => <g>/<path>/<text>)}`
(or any `{dynamicExpr}` child) placed directly inside `<svg>` is invisible in the
dev preview, while *attribute*-driven paths (`d={computed}`) and *literal-element*
children render fine. The app_preview screenshot is NOT lying — it shows the real
(hidden) DOM. Confirm with a DOM probe: the mapped element's ancestor chain reads
`... < span{display:none} < svg`, and `svg.children` contains stray `<span>`s where
the maps should be.

**Why dev-only:** the wrap is absent from the CRA production build AND from the
separate Vite/React-Router marketing prerender — both render the arcs correctly
(marketing-build prerenders `/` and `/method` clean).

**How to apply / fix:** never put a dynamic `{expr}` as a *child* of an SVG
element. Push repeated geometry into the `d` attribute — concatenate per-item
subpaths into ONE multi-subpath `d` string and render a single `<path>` (attribute
values are never wrapped). Conditional per-item `<text>` may stay a `.map()` only
because it's gated off in the live variant, so the wrapper is empty/harmless.

For a dynamic CSS string, use a normal imported stylesheet when practical. If the
CSS must remain component-local, set the style tag with
`dangerouslySetInnerHTML={{ __html: cssString }}` so the expression is a prop, not
a wrapped child. Verify computed styles in the dev preview, not only the test DOM.

**Red herrings (do NOT chase):** React/react-dom version mismatch, duplicate React,
SVG namespace, defs/clipPath nesting, `<g>` wrappers, element position, React key
collisions — all ruled out here; the cause is purely the dev wrapper span.

**HMR note:** transient "Invalid hook call ... in <SprintScheduleDay>" errors seen
*while editing* this component are Fast-Refresh artifacts of hot-swapping a module
mid-edit, not a real defect; a full workflow restart clears them and the
post-restart render is clean.

## Native table structure

Dynamic row, header and cell lists have the same foreign-wrapper problem under
`thead`, `tbody` and `tr`. A production render can be correct while the preview
and instrumented tests emit native-table nesting warnings.

**Why:** `display: contents` does not make a span a valid child of a native table
section or row. Parsing static markup may move the invalid spans outside the
table and conceal the original problem.

**How to apply:** pass mapped children through the native element's `children`
prop, or use `React.createElement`, rather than a JSX child expression. Check
the unparsed markup as well as the parsed DOM when testing table structure.

## HTML wrappers and layout assertions

The same preview transform also wraps ordinary dynamic text and child slots in
`span[data-ve-dynamic]` with `display: contents`. These spans have no layout box,
and they can sit between an element and the parent implied by the JSX.

**Why:** a text locator returned the wrapper instead of its visible paragraph,
so its bounding box was null. A direct-parent unit assertion also hit the wrapper.

**How to apply:** measure the actual paragraph, button or card when checking
layout, not an expression's text wrapper. Use containment or `closest()` when a
parent assertion should ignore transparent wrappers. Keep width/height checks
for meaningful content: a root overflow check alone misses collapsed flex text.
