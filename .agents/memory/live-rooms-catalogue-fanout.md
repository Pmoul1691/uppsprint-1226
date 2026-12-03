---
name: Live Rooms catalogue fan-out
description: What actually needs touching when adding/removing a room in the always-on Live Rooms catalogue, and what updates automatically.
---

Adding a room to the static `LIVE_ROOMS` catalogue (backend/routes/live_rooms.py) is nearly self-contained:

- **Automatic**: join flow, instance/overflow logic, `live-<key>-<idx>` naming, live-count, public peek, and SMS nudges all iterate the catalogue generically. Nudges skip non-rhythm rooms, so freeform (always-open) rooms never trigger nudges.
- **Manual (only 1 spot)**: the `THEME` map in `frontend/src/components/coworking/LiveRoomsSection.jsx` needs a color entry for any new `theme` key (falls back to `THEME.focus` gracefully if missed).
- **Ordering matters for marketing**: `HeroLivePeek.jsx` renders `rooms.slice(0, 4)` from the public peek — the catalogue's LIST ORDER decides which rooms appear on the public landing hero. Inserting a room early pushes another out of the hero.
- **Naming constraint**: no room key may be a prefix of another key (occupancy matching uses `startswith(f"live-{key}-")`).
- Room modes: `freeform` = always open (phase "open", null endpoints); `rhythm` = synced 75/15 cycle.

**Test gotcha**: the live-rooms test files historically pinned an exact room set and a hardcoded real prod user id — both rot. Use superset assertions for the catalogue and a seeded+cleaned TEST user fixture (endpoints 404 "User not found" for JWTs whose user isn't in the DB).
