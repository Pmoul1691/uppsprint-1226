---
name: Results scoreboard consolidation
description: Single-scoreboard decision and the celebration/score honesty rules.
---
- Results remains the detailed personal scoreboard. Today may show the owner's explicitly requested compact personal progress summary, using the same counting source and selected period. Profile stays identity-only.
- **Why:** the owner requested the Today exception on December 3, 2026; duplicated independent counters previously drifted.
- **How to apply:** share calculations rather than recreating counters. Follow DESIGN.md for placement; do not treat the older Results-only or timer-first rules as prohibiting this specific summary.
- Open commitment management belongs under Today, while Results stays retrospective: completed work, sprint history, streaks, and progress.
- **Why:** mixing unfinished actions into Results blurs the member's next step with their evidence of progress; Today is already the active-work home.
- **How to apply:** keep the internal Commitments destination available from Today, but do not restore it as a primary nav tab or place open-work management inside Results.
- Celebration milestones must key off the server's authoritative post-completion count (carried on the completion event), never client profile state loaded at mount — it goes stale between completions.
- Profile payloads come in two streak shapes (`current_streak` vs `current_streak_days`); anything scoring or displaying streaks must normalize both, ideally inside the shared helper so callers can't diverge.
