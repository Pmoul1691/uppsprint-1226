---
name: Leader weekly group report
description: User-approved aggregate reporting scope and privacy boundaries for app-sponsoring leaders.
---

The user chose a weekly email and the same in-app report covering all sponsored members' app activity, not only program-linked work. This choice authorizes combined group reporting, not broader individual-member reporting. Existing brokerage program-progress limits and coach/mentor access remain separate.

**Why:** Leaders and brokers supplying the app need to understand participation, repeat use, and follow-through without exposing people's work or coaching conversations.

**How to apply:** Resolve the current leader's assigned sponsored cohort on the server and preserve the existing hierarchy's sharing gates. Include only aggregate participation, completed Sprints, recorded focus minutes, completed Commitments, repeat participation, and eligible comparisons. Do not turn these into claims about sales results or employee productivity.

Keep reports on fixed completed local calendar weeks. Hide group results below five contributors and hide each activity metric below five contributors to that metric. Never substitute zero for a withheld figure. Preserve the same weekly snapshot in email and in-app; if cohort membership or account timezone changes after snapshot creation, withhold that period rather than exposing recalculated differences.

**Why:** Removing names alone does not protect small groups. Comparing changing rosters or different report queries can reveal an individual's contribution.

**How to apply:** Do not add individual rows, small-cohort filters, daily breakdowns, work titles, or coaching text to this report. Automated delivery needs a real production-only, leader-gated background lifecycle, durable send dedupe, and retry on provider failure. Historical scheduler helpers alone are not proof an email job actually runs.
