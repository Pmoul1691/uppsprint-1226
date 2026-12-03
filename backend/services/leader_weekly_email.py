"""Deliver the same sanitized snapshot used by the leader's in-app report."""
import asyncio
import hashlib
import html
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError
from services.leader_weekly_report import account_timezone, as_utc, get_report

logger = logging.getLogger(__name__)
REPORT_URL = "https://ultradians.com/business"
PREFERENCES_URL = "https://ultradians.com/settings/notifications"


def render_report(report):
    escape = lambda value: html.escape(str(value), quote=True)
    metrics = report["metrics"]
    content = f"<p>{escape(report['privacy']['message'])}</p>"
    if metrics is not None:
        labels = {
            "sponsored_members": "Sponsored members",
            "participating_members": "Members participating",
            "participation_percent": "Participation (%)",
            "repeat_participants": "Participated in both weeks",
            "sprints_completed": "Sprints completed",
            "active_focus_minutes": "Recorded focus minutes",
            "commitments_completed": "Commitments completed",
        }
        content += "<table style='width:100%;border-collapse:collapse'>"
        for key, label in labels.items():
            value = metrics.get(key)
            shown = "Hidden for privacy" if value is None else f"{value:,}"
            content += f"<tr><th style='text-align:left;padding:10px;border-bottom:1px solid #e4e9eb'>{label}</th><td style='text-align:right'>{shown}</td></tr>"
        content += "</table>"
        comparisons = report.get("comparison") or {}
        for key, label in (
            ("participating_members_change", "Participation"),
            ("sprints_completed_change", "Completed Sprints"),
            ("commitments_completed_change", "Completed Commitments"),
        ):
            delta = comparisons.get(key)
            if delta is not None:
                content += f"<p>{label}: {delta:+,} compared with the previous week.</p>"
    definitions = "".join(f"<li>{escape(line)}</li>" for line in report["definitions"])
    return f"""<!DOCTYPE html><html><body style="margin:0;background:#f5f9fa;color:#24343c;font-family:Arial,sans-serif">
<main style="max-width:580px;margin:auto;padding:32px 24px">
<p style="color:#b25f63;font-weight:bold">UpSprint.io</p><h1>Weekly progress report</h1>
<h2>{escape(report['account_name'])}</h2>
<p>{escape(report['scope_label'])}<br>{escape(report['period']['label'])} · {escape(report['period']['timezone'])}</p>
{content}<ul style="font-size:13px;line-height:1.7">{definitions}</ul>
<p><a href="{REPORT_URL}" style="display:inline-block;background:#b25f63;color:white;border-radius:24px;padding:12px 20px;text-decoration:none">Open your weekly report</a></p>
<p style="font-size:12px">You receive this because you lead this sponsored group. <a href="{PREFERENCES_URL}">Manage weekly team emails</a>.</p>
</main></body></html>"""


def report_text(report):
    lines = ["Weekly progress report", report["account_name"], report["scope_label"],
             report["period"]["label"] + " (" + report["period"]["timezone"] + ")",
             report["privacy"]["message"]]
    labels = {"sponsored_members": "Sponsored members", "participating_members": "Members participating",
              "participation_percent": "Participation (%)", "repeat_participants": "Participated in both weeks",
              "sprints_completed": "Sprints completed", "active_focus_minutes": "Recorded focus minutes",
              "commitments_completed": "Commitments completed"}
    if report["metrics"] is not None:
        for key, label in labels.items():
            value = report["metrics"].get(key)
            lines.append(f"{label}: {'Hidden for privacy' if value is None else value}")
        for key, label in (("participating_members_change", "Participation change"),
                           ("sprints_completed_change", "Completed Sprints change"),
                           ("commitments_completed_change", "Completed Commitments change")):
            delta = (report.get("comparison") or {}).get(key)
            if delta is not None:
                lines.append(f"{label} from the previous week: {delta:+,}")
    return "\n".join(lines + report["definitions"] + [
        "Open your weekly report: " + REPORT_URL, "Manage weekly team emails: " + PREFERENCES_URL,
    ])


async def send_report(database, team, user, *, now=None):
    if not user.get("email") or (user.get("notifications") or {}).get("team_scoreboard") is False:
        return False
    now = now or datetime.now(timezone.utc)
    report = await get_report(database, team, user, now=now)
    key = hashlib.sha256(f"{team['team_id']}:{user['user_id']}:{report['period']['week_id']}".encode()).hexdigest()
    owner_token = uuid.uuid4().hex
    claim = {"_id": key, "status": "sending", "reserved_at": now, "owner_token": owner_token}
    try:
        await database.leader_weekly_email_deliveries.insert_one(claim)
    except DuplicateKeyError:
        existing = await database.leader_weekly_email_deliveries.find_one({"_id": key})
        if not existing or existing["status"] == "sent":
            return False
        if existing["status"] == "sending" and as_utc(existing["reserved_at"]) > now - timedelta(minutes=10):
            return False
        updated = await database.leader_weekly_email_deliveries.update_one(
            {"_id": key, "owner_token": existing["owner_token"], "status": existing["status"]},
            {"$set": {field: value for field, value in claim.items() if field != "_id"}},
        )
        if not updated.modified_count:
            return False
    try:
        from emails.service import BrevoEmailService, EmailRecipient
        # Recheck membership and consent after claiming, before crossing the email boundary.
        current = await database.users.find_one({"user_id": user["user_id"], "team_id": team["team_id"]})
        current_team = await database.teams.find_one({"team_id": team["team_id"], "status": "active"})
        if not current or not current_team or not current.get("email") or (current.get("notifications") or {}).get("team_scoreboard") is False:
            raise ValueError("Recipient no longer eligible")
        report = await get_report(database, current_team, current, now=now)
        result = await asyncio.to_thread(
            BrevoEmailService().send_email,
            to=[EmailRecipient(email=current["email"], name=current.get("name"))],
            subject=f"Weekly progress report: {report['account_name']}",
            html_content=render_report(report),
            text_content=report_text(report),
            tags=["team-scoreboard", "weekly-progress"],
            idempotency_key="weekly-group-" + key,
        )
        success = result.get("status") == "sent"
    except Exception as exc:
        logger.warning("Weekly group report delivery failed: %s", type(exc).__name__)
        success = False
    await database.leader_weekly_email_deliveries.update_one(
        {"_id": key, "owner_token": owner_token},
        {"$set": {"status": "sent" if success else "failed"}},
    )
    return success


async def run_round(database, *, now=None):
    now = now or datetime.now(timezone.utc)
    processed = sent = 0
    async for team in database.teams.find({"status": "active"}):
        tz_name = await account_timezone(database, team)
        local = now.astimezone(ZoneInfo(tz_name))
        # Due Monday at 8. Later rounds catch up after a failed send or restart.
        if local.weekday() == 0 and local.hour < 8:
            continue
        from routes.teams import _business_setup
        setup = _business_setup(team)
        candidates = {team.get("team_lead_user_id"), *(setup.get("organization_leader_user_ids") or [])}
        for unit in setup.get("teams") or []:
            candidates.update(unit.get("lead_user_ids") or [])
        for group in setup.get("groups") or []:
            candidates.update(group.get("facilitator_user_ids") or [])
        async for user in database.users.find({"user_id": {"$in": list(candidates - {None})}, "team_id": team["team_id"]}):
            try:
                processed += 1
                if await send_report(database, team, user, now=now):
                    sent += 1
            except Exception as exc:
                logger.warning("Weekly group report skipped: %s", type(exc).__name__)
    return {"processed": processed, "sent": sent}


async def run_loop(database):
    """Leader-gated by server startup; never send automated email from dev."""
    await asyncio.sleep(45)
    while True:
        try:
            if os.environ.get("REPLIT_DEPLOYMENT") == "1":
                await run_round(database)
        except Exception as exc:
            logger.warning("Weekly group report round failed: %s", type(exc).__name__)
        await asyncio.sleep(15 * 60)
