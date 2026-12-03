---
name: Results scoreboard consolidation
description: Single-scoreboard decision and the celebration/score honesty rules.
---
- Execution stats live in ONE place — the Results scoreboard — with every number scope-labeled ("· lifetime" / "· this week"). Profile is identity-only; timezone belongs with preferences; referral has its own invite page.
- **Why:** duplicated stat blocks drifted and showed phantom counters; a single labeled scoreboard is the only honest surface.
- **How to apply:** don't reintroduce stat/referral/timezone blocks on other pages; new metrics go on Results with an explicit scope label.
- Open commitment management belongs under Today, while Results stays retrospective: completed work, sprint history, streaks, and progress.
- **Why:** mixing unfinished actions into Results blurs the member's next step with their evidence of progress; Today is already the active-work home.
- **How to apply:** keep the internal Commitments destination available from Today, but do not restore it as a primary nav tab or place open-work management inside Results.
- Celebration milestones must key off the server's authoritative post-completion count (carried on the completion event), never client profile state loaded at mount — it goes stale between completions.
- Profile payloads come in two streak shapes (`current_streak` vs `current_streak_days`); anything scoring or displaying streaks must normalize both, ideally inside the shared helper so callers can't diverge.
