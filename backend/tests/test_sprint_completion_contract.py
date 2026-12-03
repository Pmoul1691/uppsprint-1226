"""Lockstep contract tests for the sprint-completion celebration pipeline.

The celebration milestones (first sprint, 10th sprint, share toast) must key
off the server's AUTHORITATIVE post-completion lifetime count, carried from
POST /api/sprints/quick-complete → the 'ultradia-sprint-completed' event →
AppShell's milestone listener. These static lockstep checks (same style as
the SEO/coaching-retired suites — no DB needed) fail loudly if any link in
that chain renames a field and silently breaks the contract.

Also pins the Accountability hero benchmark label: the community-comparison
percentile ranks COMPLETION RATE (see get_community_comparison), so the UI
copy must say so — a bare "Higher than X%" would overclaim.
"""

import os
import re

_HERE = os.path.dirname(os.path.abspath(__file__))
_BACKEND = os.path.dirname(_HERE)
_FRONTEND_SRC = os.path.join(os.path.dirname(_BACKEND), "frontend", "src")


def _read(*parts):
    with open(os.path.join(*parts), "r", encoding="utf-8") as f:
        return f.read()


def test_quick_complete_returns_authoritative_total():
    src = _read(_BACKEND, "server_legacy_routes.py")
    m = re.search(
        r'@api_router\.post\("/sprints/quick-complete"\).*?\n(?=@api_router\.)',
        src,
        re.S,
    )
    assert m, "quick-complete route not found in server_legacy_routes.py"
    body = m.group(0)
    assert '"total_sprints_completed": total_completed' in body, (
        "quick-complete must return the post-completion lifetime count as "
        "'total_sprints_completed' — celebrations key off it."
    )
    # The count must come from db.sprint_logs completed:True (source of truth),
    # never the phantom user.total_sprints field.
    assert re.search(
        r'db\.sprint_logs\.count_documents\(\s*\{"user_id": user\["user_id"\], "completed": True\}',
        body,
    ), "post-completion total must be counted from db.sprint_logs completed:True"


def test_completion_paths_share_one_post_persistence_server_count_event():
    src = _read(_FRONTEND_SRC, "components", "focus", "useFocusState.js")
    persist = src.split("const persistSprintCompletion = async", 1)[1].split(
        "const isCurrentCompletion", 1
    )[0]
    assert persist.index("await saveCompletionSnapshot") < persist.index("window.dispatchEvent")
    assert "if (!snapshot.saved)" in persist
    assert persist.count("new CustomEvent('ultradia-sprint-completed'") == 1
    assert "totalSprints: data.total_sprints_completed ?? null" in persist
    assert "await persistSprintCompletion('complete')" in src
    assert "await persistSprintCompletion('finish')" in src
    assert "const completeAndContinue = completeTask" in src
    # The shared persistence helper must reject an unconfirmed write.
    helper = _read(_FRONTEND_SRC, "components", "focus", "sprintCompletion.js")
    assert "if (!response.ok)" in helper
    assert "if (!data?.log_id)" in helper


def test_appshell_milestones_use_event_detail():
    src = _read(_FRONTEND_SRC, "components", "AppShell.jsx")
    assert "e?.detail?.totalSprints" in src, (
        "AppShell's milestone listener must read the server count from the event detail"
    )
    # Milestones evaluate the authoritative POST-completion total.
    assert "total === 1" in src and "total === 10" in src


def test_benchmark_label_matches_percentile_semantics():
    backend_src = _read(_BACKEND, "server_legacy_routes.py")
    # The endpoint's percentile is completion-rate based; if that ever changes,
    # revisit the hero copy below.
    assert re.search(
        r'users_below = sum\(1 for u in all_users if \(u\.get\("completion_rate", 0\) or 0\) < user_completion\)',
        backend_src,
    ), "community-comparison percentile is expected to rank completion_rate"

    hero_src = _read(_FRONTEND_SRC, "components", "dashboard", "results", "scoreboard.jsx")
    assert "Completion rate higher than" in hero_src, (
        "Accountability hero benchmark must be labeled as a COMPLETION-RATE "
        "percentile — the endpoint does not rank the composite score."
    )
    assert re.search(r"Higher than \{benchmark\}% of Ultradians", hero_src) is None, (
        "unlabeled benchmark copy would overclaim what the percentile measures"
    )
