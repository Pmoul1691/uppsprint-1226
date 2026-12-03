"""Single source of truth for the daily sprint windows (start/end per slot) and
their human labels. Imported by routes/sprint_rooms.py, routes/coworking.py and
routes/sprint_syncs.py so the schedule never drifts between modules.

Canonical model ("The Ultradian Method"): every sprint is focus + 15 min
recovery inside one contiguous window — S1 75+15=90, S2 75+15=90, S3 45+15=60,
LUNCH 30 min between S3 and S4, S4 75+15=90 (the transactional exception —
administrative work survives depleted attention), S5 45+15=60, S6 45+15=60.
Total day = 480 minutes = 8 hours, 8:00am to 4:00pm. Focus totals 360 min;
generative sprints (1, 2, 3, 5) total 240 min — Ericsson's ceiling.
Times are interpreted in the user's own timezone."""

import json
from pathlib import Path

# One shared configuration file is consumed by this backend API and bundled
# with the client. No independent frontend schedule or duration table exists.
SPRINT_MODEL = json.loads((Path(__file__).resolve().parents[1] /
                          "frontend/src/config/sprintModel.json").read_text())
FOCUS_MINUTES = SPRINT_MODEL["focus_minutes"]
RECOVERY_MINUTES = SPRINT_MODEL["recovery_minutes"]
LUNCH_MINUTES = SPRINT_MODEL["lunch_minutes"]


def _clock(minutes):
    return f"{minutes // 60 % 24:02}:{minutes % 60:02}"


_start = 8 * 60
_cycle = FOCUS_MINUTES + RECOVERY_MINUTES
SPRINT_WINDOWS = {
    i + 1: (_clock(_start + i * _cycle + (LUNCH_MINUTES if i >= 3 else 0)),
            _clock(_start + (i + 1) * _cycle + (LUNCH_MINUTES if i >= 3 else 0)))
    for i in range(SPRINT_MODEL["max_daily_sprints"])
}

SPRINT_LABELS = {
    1: "Revenue Generation",
    2: "Creative & Strategic",
    3: "Revenue Rhythm",
    4: "Administrative",
    5: "Field & Development",
    6: "Close Loops",
}

# Focus minutes per slot; every slot then gets RECOVERY_MINUTES of recovery
# inside its window (window length = focus + recovery).
SPRINT_FOCUS_MINUTES = {i: FOCUS_MINUTES for i in SPRINT_WINDOWS}

# Lunch is a first-class 30-minute block between Sprint 3 and Sprint 4.
LUNCH_WINDOW = (_clock(_start + 3 * _cycle), _clock(_start + 3 * _cycle + LUNCH_MINUTES))

# Work type per slot — Sprint 4 is the transactional exception after lunch.
SPRINT_WORK_TYPE = {
    1: "generative",
    2: "generative",
    3: "generative",
    4: "transactional",
    5: "generative",
    6: "non-generative",
}

# Per-sprint coaching one-liners (kept in lockstep with frontend constants).
SPRINT_COACHING = {
    1: "Generative · full battery · protect it",
    2: "Generative · deep strategic work while capacity holds",
    3: "Generative · shorter block, battery drawing down",
    4: "Transactional · admin runs fine on tired attention",
    5: "Generative · what you have left in the tank goes here",
    6: "Close loops · clarity, not fire",
}

# Sprints 1–3 are the "sacred" non-negotiable blocks.
SPRINT_NON_NEGOTIABLE = {1, 2, 3}
