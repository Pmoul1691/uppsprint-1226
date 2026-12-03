---
name: Cowork calendar DST window
description: How the cowork day grid handles DST transitions; tz_offset sampling rules and the fall-back shadow-hour fix.
---

The cowork schedule endpoint builds a UTC window from client-supplied `tz_offset` (civil-day start) and `tz_offset_end` (next civil-day start). When `tz_offset_end < tz_offset` (fall-back) the window extends by the exact difference; a 60-minute fallback usually yields 17 slots, while a 30-minute fallback can correctly remain at 16 because the shared clock is 90 minutes.

**Why:** Sampling the offset at noon of the selected day gave the POST-transition offset on fall-back days, so the repeated 1 a.m. hour fell in no day's window — a bookable-but-invisible "shadow" slot. Sampling both offsets at 00:01 (start of selected day, and of the next day) fixes it.

**How to apply:** Any new client of the schedule API (extension, mobile, tests) must send offsets sampled at civil-day starts, never noon. Tests use real client offset pairs (e.g. US Eastern fall-back = -240/-300, Lord Howe = +660/+630); hand-picked offsets can mask the production path. The grid slot count is NOT a fixed 16 — don't hardcode it.
