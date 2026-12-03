---
name: Results page scope
description: Why the Results (Dashboard) page deliberately omits social comparison and which gated sections must stay hidden.
---

# Results page is personal-only by design

The Results page (DashboardPage) shows only the user's OWN rhythm/stats: streak,
tasks shipped, today's progress, a 7-day sprint rhythm strip, completed-today,
averages, recently-completed.

It intentionally does NOT surface peer/Circle/Community comparison or rankings.
DashboardPage still *contains* those sections (ComparisonSection, AssessmentSection,
StatsGridSection, ExecutionComparison, and a Recharts ChartsSection) but they are
gated behind `ALPHA_DASHBOARD` flags that are all `false`.

**Why:** Owner direction for the Ultradia rebuild is "deadly-simple" + "hide all
social" (Circles/Feed retired). Social comparison and heavy Recharts charts
contradict both goals. The retired Analytics page was almost entirely social
comparison; only its personal "weekly view" was worth folding in (done as the
dependency-free WeeklyRhythmSection).

**How to apply:** Do not un-gate the social/Recharts ALPHA_DASHBOARD sections to
"add analytics back" unless the owner explicitly reverses the hide-social
decision. Prefer lightweight, dependency-free, personal-only additions.
