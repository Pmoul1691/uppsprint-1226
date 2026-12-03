"""Small vocabulary guard for the member-facing task-178 surfaces.

This is intentionally a manifest, rather than a repository-wide word scan.
``task`` and ``room`` are valid implementation vocabulary (Google Tasks and
the shared Room are examples), and scanning every source literal would make
the guard noisy and difficult to review.
"""

from pathlib import Path
import re


REPO = Path(__file__).resolve().parents[2]

# Keep this list limited to files that actually render member copy or produce
# member notifications. Add a file here when its copy becomes part of the
# vocabulary contract; do not turn this into a glob over frontend/.
CRITICAL_FILES = {
    "frontend/src/components/NotificationSettings.jsx": (
        "Sprint Reminders",
        "Weekly Progress",
        "Booked Sprint Reminder Emails",
        "Sprint Room Alerts",
        "Open commitments",
        "Google Tasks",
    ),
    "frontend/src/components/DashboardPage.jsx": (
        "Commitments completed",
        "Today's Progress",
    ),
    "frontend/src/components/SmsOptInPage.jsx": (
        "Sprint reminders",
        "evening check-ins",
    ),
    "frontend/src/components/coworking/LiveRoomsSection.jsx": (
        "booked this Sprint",
        "Live rooms",
    ),
    "frontend/src/components/SprintSuggestionToast.jsx": (
        "Start Next Sprint",
        "Take a Break",
    ),
    "frontend/src/components/focus/ActiveTimerCard.jsx": (
        "Create or Join a Room",
        "Add a room to this sprint",
    ),
    "frontend/src/components/focus/CommitmentsList.jsx": (
        "Local Commitments",
    ),
    "frontend/src/components/dashboard/results/sections.jsx": (
        "Today's Progress",
        "Commitments",
        "Sprint Rhythm",
    ),
    "frontend/src/components/dashboard/WeeklyStrategicSession.jsx": (
        "Weekly Progress Sprint",
        "Sprint Complete!",
        "Your Commitments have been captured.",
    ),
    "frontend/src/components/ultradia/TeamDashboardPage.jsx": (
        "Private Progress reporting roles saved.",
    ),
    "frontend/src/components/AppShell.jsx": (
        "You're mid-Sprint.",
        "Your Sprint is still on the clock.",
        "Name this Commitment",
    ),
    "frontend/src/components/IntegrationsPage.jsx": (
        "Weekly Progress Sprint",
    ),
    "frontend/src/components/sprintRoom/RecordingControls.jsx": (
        "the Sprint ends",
        "Progress report",
    ),
    "frontend/src/components/sprintRoom/ObjectivesSidebar.jsx": (
        "Name this Commitment",
    ),
    "frontend/src/components/focus/useFocusState.js": (
        "No other Commitments to switch to.",
        "Your Sprint continues with this Commitment.",
    ),
    "frontend/src/components/onboarding/SprintLaunchGuide.jsx": (
        "<SprintSetupChoices",
    ),
    "frontend/src/components/onboarding/SprintSetupChoices.jsx": (
        "Write the next concrete Commitment",
        "Choose your first Commitment",
    ),
    "frontend/src/components/ui/empty-states.jsx": (
        "Add your first Commitment",
        "Start your first Sprint.",
        "Complete Sprints and Commitments",
    ),
    "frontend/src/components/cowork/CoworkCalendar.jsx": (
        "any Sprint",
        "Any Sprint, any work.",
    ),
    "frontend/src/components/HeroRoomPulse.jsx": (
        "Live Rooms open now. Start a Sprint",
    ),
    "frontend/src/components/UltradianDial.jsx": (
        "left in Sprint",
    ),
    "frontend/src/components/ultradia/LiveTimerMockup.jsx": (
        "Left in Sprint",
    ),
    "frontend/src/components/focus/WhatsNextPanel.jsx": (
        "Join a room and get into the work.",
        "Sprint on my own",
        "Return to your Room",
    ),
    "frontend/src/contexts/SprintRoomContext.jsx": (
        "Sprint Room",
        "Live Room",
        "How did your Commitment go?",
        "Back to Focus",
    ),
    "backend/cowork_notifications.py": (
        "Your Sprint starts soon",
        "Join your Sprint",
        "View your schedule",
    ),
    "backend/email_nudges.py": (
        "Your Sprint is live",
        "shared a Room before",
    ),
    "backend/emails/templates/welcome.html": (
        "Choose a Commitment.",
        "your Commitments drop right into your Sprints",
    ),
    "backend/emails/templates/weekly_results.html": (
        "Your Progress",
        "Commitments completed",
        "Sprints",
        "View your Progress",
    ),
}

# These are the old *member-facing phrases*. Do not prohibit individual
# identifiers or API vocabulary: ``googleTaskId``, ``sessionCommitments``,
# and ``RoomRealtimeProvider`` are implementation details, not product copy.
FORBIDDEN_PHRASES = (
    re.compile(r"\bfocus session\b", re.I),
    re.compile(r"\bcoworking session\b", re.I),
    re.compile(r"\bbooked session\b", re.I),
    re.compile(r"\bshared session\b", re.I),
    re.compile(r"\bTasks Done\b", re.I),
    re.compile(r"\bSprint objective\b", re.I),
    re.compile(r"\bco[- ]working\b", re.I),
    re.compile(r"\bresults dashboard\b", re.I),
    re.compile(r"\bweekly strategic session\b", re.I),
)

# Explicitly documented exclusions keep future additions from accidentally
# treating legitimate technical vocabulary as user-facing copy. These are
# applied before the phrase checks and deliberately do not hide arbitrary
# source text.
ALLOWED_TECHNICAL_CONTEXTS = (
    re.compile(r"\bGoogle Tasks\b", re.I),
    re.compile(r"\bgoogleTask[A-Za-z_]*\b"),
    re.compile(r"\bsession(?:Commitments|Data|Complete|Id|Token|Reminders?)\b"),
    re.compile(r"\b(?:LiveKit)?Room[A-Za-z_]*\b"),
)

# These active files contain legacy terminology in internal identifiers, so
# guard their exact member-facing copy rather than broadly banning words.
ACTIVE_COPY_CONTRACTS = {
    "backend/services/meeting_summary_generator.py": {
        "required": (
            "private Progress reports",
            '"title": "private Progress report"',
            'or "Sprint Progress"',
            '"Your private Progress report"',
            "_canonical_progress_title(data.get(\"title\"))",
            "_canonical_progress_copy(data.get(\"overview\"), 1500)",
            "room_label or 'UpSprint.io Sprint'",
        ),
        "forbidden": (
            "private meeting reports",
            '"title": "private meeting report"',
            'or "Coworking session"',
            '"Your private meeting report"',
            "room_label or 'UpSprint.io session'",
        ),
    },
    "backend/services/sprint_plan_calendar.py": {
        "required": ("o.get('objective') or 'Commitment'",),
        "forbidden": ("o.get('objective') or 'Sprint objective'",),
    },
    "backend/services/meeting_reports.py": {
        "required": (
            "Progress report:",
            "Progress Digest",
            ">Commitments</h3>",
            "PRIVATE PROGRESS REPORT",
        ),
        "forbidden": (
            "Meeting Report Digest",
            ">Action Items</h3>",
            "PRIVATE REPORT",
            " or 'Session'",
        ),
    },
    "backend/routes/member_messages.py": {
        "required": ("Messages are held until your Sprint ends.",),
        "forbidden": ("Messages are held until your focus session ends.",),
    },
    "backend/sms_reminders.py": {
        "required": (
            "a fresh set of Sprints",
            "meaningful Commitment",
            "No Sprints or Commitments scheduled",
            'plural = "Sprints" if sprints != 1 else "Sprint"',
        ),
        "forbidden": (
            "a fresh set of 90-minute cycles",
            "meaningful task",
            "No rooms or tasks scheduled",
            'plural = "sprints" if sprints != 1 else "sprint"',
        ),
    },
    "backend/cowork_notifications.py": {
        "required": ("manage Sprint bookings",),
        "forbidden": ("manage session bookings",),
    },
    "frontend/src/components/reports/MeetingReportsPanel.jsx": {
        "required": (
            'title="Progress report"',
            ')} Progress report</p>',
            "No overview was captured for this Sprint.",
        ),
        "forbidden": (
            'aria-label="Meeting report"',
            ')} meeting report</p>',
            "No overview was captured for this meeting.",
        ),
    },
    "frontend/src/components/NotificationSettings.jsx": {
        "required": (
            "sample Sprints, Commitments, and analytics",
            "3 open Commitments, grouped by Sprint slot",
            "completed Sprint",
        ),
        "forbidden": (
            "sample sprints, tasks, and analytics",
            "3 open commitments, grouped by sprint slot",
            "completed sprint",
        ),
    },
    "frontend/src/components/AuthenticatedHomePage.jsx": {
        "required": ("Start a Sprint", "Join a Sprint Room", "Your first Sprint"),
        "forbidden": ("Start a sprint", "Join a sprint room", "Your first sprint"),
    },
    "frontend/src/components/sprintRoom/ObjectivesSidebar.jsx": {
        "required": ("Your Commitments for this Sprint", "Use these Commitments?"),
        "forbidden": ("Your objectives for this sprint", "Use these objectives?"),
    },
    "frontend/src/components/SprintPlansPage.jsx": {
        "required": ("Designing your Sprint Plan", "one focused Commitment per Sprint day"),
        "forbidden": ("Designing your sprint plan", "one focused objective per sprint day"),
    },
    "frontend/src/components/dashboard/results/sections.jsx": {
        "required": ("No Sprints logged", "Start a Sprint", "Per completed Sprint"),
        "forbidden": ("No sprints logged", "Start a sprint", "Per completed sprint"),
    },
    "frontend/src/components/RoomsMarketplacePage.jsx": {
        "required": ("recurring Sprint Room", "Upcoming Sprints", "Next Sprint"),
        "forbidden": ("recurring sprint room", "Upcoming sessions", "Next session"),
    },
    "frontend/src/components/RoomJoinPage.jsx": {
        "required": ('countdown.live ? "Live" : "Next Sprint"',),
        "forbidden": ('countdown.live ? "Live" : "Next session"',),
    },
    "frontend/src/components/SmartScheduleModal.jsx": {
        "required": ("{n} Sprint",),
        "forbidden": ("{n} sprint",),
    },
    "frontend/src/components/SprintProgramEnrollModal.jsx": {
        "required": ("1 Sprint per day", "6 Sprints"),
        "forbidden": ("1 sprint per day", "6 sprints"),
    },
    "frontend/src/components/CoachPage.jsx": {
        "required": ("What deserves your next Sprint?",),
        "forbidden": ("What deserves your next sprint?",),
    },
    "frontend/src/components/focus/CommitmentsList.jsx": {
        "required": ("Start a Sprint on this Commitment",),
        "forbidden": ("Start a sprint on this task",),
    },
    "frontend/src/components/ui/empty-states.jsx": {
        "required": ("Add your first Commitment", "Start your first Sprint."),
        "forbidden": ("Add your first task", "Start your first sprint."),
    },
    "frontend/src/components/focus/WhatsNextPanel.jsx": {
        "required": (
            "Join a room and get into the work.",
            "Sprint on my own",
            "Return to your Room",
        ),
        "forbidden": ("one thing. The sprint",),
    },
    "frontend/src/components/dashboard/WeeklyStrategicSession.jsx": {
        "required": ("Weekly Progress Sprint", "Sprint Complete!"),
        "forbidden": ("Weekly Strategic Session", "Session Complete!"),
    },
    "frontend/src/components/ultradia/TeamDashboardPage.jsx": {
        "required": ("Private Progress reporting roles saved.",),
        "forbidden": ("Private meeting reporting roles saved.",),
    },
    "frontend/src/components/AppShell.jsx": {
        "required": ("Your Sprint is still on the clock.", "Name this Commitment"),
        "forbidden": ("Your sprint is still on the clock.", "Name this task"),
    },
}


def _text(relative_path):
    return (REPO / relative_path).read_text(encoding="utf-8")


def _without_allowed_technical_contexts(text):
    for pattern in ALLOWED_TECHNICAL_CONTEXTS:
        text = pattern.sub("", text)
    return text


def test_vocabulary_contract_files_exist():
    missing = [path for path in CRITICAL_FILES if not (REPO / path).is_file()]
    assert not missing, f"task-178 vocabulary contract files are missing: {missing}"


def test_active_canonical_vocabulary_is_present():
    missing = {
        path: [phrase for phrase in phrases if phrase not in _text(path)]
        for path, phrases in CRITICAL_FILES.items()
    }
    missing = {path: phrases for path, phrases in missing.items() if phrases}
    assert not missing, f"canonical member copy is missing: {missing}"


def test_forbidden_legacy_phrases_are_absent_from_member_surfaces():
    violations = []
    for path in CRITICAL_FILES:
        text = _without_allowed_technical_contexts(_text(path))
        for phrase in FORBIDDEN_PHRASES:
            if phrase.search(text):
                violations.append(f"{path}: {phrase.pattern}")
    assert not violations, "legacy member vocabulary found:\n" + "\n".join(violations)


def test_active_delivery_and_accessibility_copy_stays_in_lockstep():
    violations = []
    for path, contract in ACTIVE_COPY_CONTRACTS.items():
        assert (REPO / path).is_file(), f"vocabulary contract file is missing: {path}"
        text = _text(path)
        for phrase in contract["required"]:
            if phrase not in text:
                violations.append(f"{path}: missing {phrase!r}")
        for phrase in contract["forbidden"]:
            if phrase in text:
                violations.append(f"{path}: legacy phrase {phrase!r}")
    assert not violations, "active copy contract violations:\n" + "\n".join(violations)


def test_generated_progress_titles_cannot_reintroduce_legacy_terms():
    from services.meeting_summary_generator import (
        _canonical_progress_copy,
        _canonical_progress_title,
        _validate_and_normalize,
    )

    assert _canonical_progress_title("Coworking session") == "Sprint Progress"
    assert _canonical_progress_title("Coworking session recap") == "Sprint recap"
    assert _canonical_progress_title("Focus session progress") == "Sprint progress"
    assert _canonical_progress_title("Your private meeting report") == "Your private Progress report"
    assert _canonical_progress_copy("This meeting report summarizes progress.") == "This Progress report summarizes progress."
    assert _canonical_progress_copy("The customer meeting surfaced a risk.") == "The customer meeting surfaced a risk."
    assert _canonical_progress_copy("Our meeting with the client moved to Tuesday.") == "Our meeting with the client moved to Tuesday."
    assert _canonical_progress_copy("Alice scheduled a client meeting for Tuesday.") == "Alice scheduled a client meeting for Tuesday."
    assert _canonical_progress_title("Client meeting preparation") == "Client meeting preparation"

    normalized = _validate_and_normalize({
        "overview": "A focus session for the launch plan.",
        "highlights": ['"We moved the meeting to Tuesday."'],
    })
    assert normalized["overview"] == "A Sprint for the launch plan."
    assert normalized["highlights"] == ['"We moved the meeting to Tuesday."']
