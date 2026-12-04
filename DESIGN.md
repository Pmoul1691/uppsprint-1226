# UpSprint design

Version 1. Pete's specification, November 28, 2026.

This is the design authority for UpSprint, OneDay, Sober Founders and Fulton Grace Focus. It replaces the former gold, Google Material and separate partner themes. Functional access rules remain unchanged.

## Principles

- Calm, one day at a time. Give the work room to breathe.
- One job per screen. At most one accent-filled primary button. Other actions are secondary or quiet text.
- Accent means now or do this, never decoration.
- Nothing moves unless something changed.
- Shared screens, layout, components, type, spacing, generic wording and flows on every site.
- White-label identity has exactly three settings: display name, logo and accent color.
- Host resolution belongs in one central brand resolver, never in presentation branches.
- Permissions determine access. Branding does not.
- Existing public-entry wording may remain, fitted into the same shared template.
- No em dashes, emoji, stock photos or decorative filler in the app.

## Colors

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | #FFFFFF | #121215 |
| Paper | #F7F6F3 | #17171B |
| Surface | #FFFFFF | #1B1B20 |
| Line | #E7E5E0 | #2A2A31 |
| Strong line | #D6D3CC | #3A3A43 |
| Ink | #0B0B12 | #ECECEF |
| Secondary ink | #4A4A5A | #A3A3AD |
| Muted ink | #6B6B7B | #8A8A94 |
| UpSprint accent | #AE4F56 | #E07A80 |
| UpSprint accent hover | #8F4148 | Derived for dark contrast |
| UpSprint accent wash | #F6ECED | Derived for dark contrast |
| Recovery | #3E9A64 | #5FBF86 |
| Recovery text | #2F7A4A | #5FBF86 |
| Recovery wash | #EAF5EE | Derived from recovery and canvas |
| Warning | #8A5A12 on #FBF3E4 | #E9A23B |
| Error | #B42318 on #FCEBE9 | #F08A84 |

Errors always include an icon and words. Color alone must not communicate an error or status.

Dark mode replaces the former Google Blue theme. Use dark text on the dark-mode coral primary button.

Retire Google Blue #1A73E8 as a product theme, the Material grey scale, extra corals #C15E5F and #D96B68, cool tints #F7F7FA and #E4E4EB, gradient button sheens, pulsing and shimmer animations, and the misleading token name gold. Third-party identity marks retain their official colors.

## Site branding

The brand object has exactly:

1. Display name.
2. Logo.
3. Accent color.

UpSprint starts with #AE4F56. Fulton Grace Focus starts with #043B87. OneDay and Sober Founders retain their current main brand accents, verified from existing sources. Measure button text contrast. Darken any failing light-mode accent until white text reaches 4.5:1 and report the original and final values. Use a readable dark-mode variant with dark foreground text.

Derive hover and wash with the same transformation as the coral reference. Accent replaces only the coral role. Ink, neutrals, recovery, warning and error do not vary by site.

Intentional exception: on one-screen Today, “What's next” always uses solid coral #AE4F56 with white text on every host, including Fulton Grace. Use #8F4148 on hover, #78373D while pressed, and a visible coral focus outline with an offset. These states retain AA contrast. This exception changes only that button. Start Sprint keeps its existing host branding and state-dependent styling.

Public entry and sign-in use the same template: logo, site name, one sentence, one primary button, then the same short explainer sections. Existing copy is content, not additional brand configuration.

## Typography

Inter Tight for headings and numbers. Inter for everything else. Tabular numbers for time, counts and the timer.

| Role | Size / line height | Weight |
| --- | --- | --- |
| Timer | 72 / 72px | 500 |
| Display | 40 / 44px | 600 |
| Title | 28 / 34px | 600 |
| Heading | 20 / 28px | 600 |
| Body | 16 / 24px | 400 |
| Commitment title | 16 / 24px | 500 |
| Small | 14 / 20px | 400 |
| Label | 12 / 16px | Uppercase |

At most one uppercase label per screen. Sentence case everywhere else. No all-caps buttons.

## Layout and spacing

Use a 4px base: 4, 8, 12, 16, 24, 32, 48 and 64px.

Member screens are one centered column, at most 640px wide. Side padding is 24px on phone and 32px on desktop.

Exception: the one-screen Today layout at viewport widths of 1024px and above uses a centered column up to 1120px wide, including side padding. Its timer card occupies roughly 43% of the two-column content area and Commitments occupy the remaining 57%, with both aligned at the top. Commitments scroll with the page, not in a nested scrolling box. Page-wide Circle, Progress, Team, prompt and docked Room strips span the available content width. Below 1024px, keep the existing single-column layout and 640px cap. This exception applies equally to every host and does not change other member screens.

The top bar is 56px tall, logo left and avatar right. Show its bottom border only after scrolling. No permanent member sidebar. Leaders have a slim Today, Team, Results navigation only inside team views.

On Today, a compact private Your progress summary may appear above the timer
and Commitments on every host. It defaults to This week, offers Today and
View results, and must leave the current Commitment and primary Sprint action
visible on initial load at typical mobile and desktop sizes. It contains only
three metrics and at most one explicit weekly goal line. All other content
still follows the timer-first rule, except that a joined Room dock appears above
the progress summary and timer so participants and controls are immediately reachable.
This dock stays in normal page flow on desktop and phone, not as a fixed overlay.
Only the logo and account menu may remain
above the summary. Keep the
timer's own controls and Commitment entry/list controls with their sections.
Put all other controls, prompts, notices, Progress, Circle/Your people,
invitations and outreach/Notes below both sections, or in the
existing account menu. The timer's "Join/ Start a room" button uses the existing
Room join/create flow independently of starting a Sprint. Preserve direct one- or two-click paths; do not add a menu level, screen
or tab to move an action. User-opened sheets and the expanded Room remain overlays.

Touch targets are at least 44px in each interactive dimension. No horizontal viewport overflow at 390px.

## Shape, elevation and motion

- Small tags: 6px radius.
- Inputs: 10px radius.
- Cards: 16px radius.
- Buttons, pills, avatars and checkboxes: fully round.
- Resting cards: 1px line border, no shadow.
- One shadow treatment, reserved for sheets, menus and the live Sprint card.
- State transitions: 150ms ease-out. Sheets: 240ms.
- Honor reduced motion. No idle pulse, shimmer or gratuitous entrance motion.

## Shared components

### Day strip

A row of today's Sprints as 48px rounded blocks. Planned is white with a border. Live fills with accent. Done is ink. Skipped is dashed. Each block has a thin Recovery sliver at the end.

### Sprint group

Group related Commitments and show a Now pill on the live Sprint.

### Commitment row

56px minimum row height, with a round checkbox. When done, the checkbox fills Recovery green and the title becomes muted ink. No strikethrough.

### Buttons

Primary: solid accent with contrast-safe text. Secondary: outline. Quiet: text. All are pill-shaped.

### Full-screen Sprint timer

280px ring on phone, accent progress, time centered and Commitment beneath. Up to five participant avatars followed by an honest count of others sprinting now. Pause and End early controls. Recovery changes to green. Do not fabricate presence or change timer semantics for presentation.

### Results

Start with one large number, such as 3 of 4 Sprints, then the filled day strip. Use real counts and label their scope.

### Leader table

A plain table: avatar, name, mini day strip, Commitments done count and last active. Only show members and progress already authorized for that leader.

### Supporting components

Shared status pills. Inputs have a 10px radius and 16px text. Empty states are short with at most one action. Error states have an icon plus plain words.

## Icons and words

Lucide icons only, 1.5px stroke. No emoji or stock photos in app UI.

Use Objectives, Commitments, Sprints, Recovery, Room and Circle. Objectives are outcomes. Commitments are the concrete actions chosen to move toward them. Write plainly and briefly.

## Migration safety

Do not publish or republish during the migration. Pete reviews the workspace.

Preserve routes, data, accounts, sign-in, Google login, billing, Stripe, SMS, MCP and visibility rules. Keep every existing feature working. Retire duplicate custom presentation only after its functions work in shared screens.

Record a rollback baseline before implementation and an independent rollback point after each stage. Run the full frontend suite and release checks after every stage. Stop if failures cannot be fixed.
