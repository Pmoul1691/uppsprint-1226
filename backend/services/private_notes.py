"""Private read-side note aggregation. Existing note fields are never migrated."""
from datetime import datetime, timezone


def _stamp(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc).isoformat()
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc).astimezone(timezone.utc).isoformat()
    except (ValueError, TypeError):
        return ""


def _texts(value):
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [text for item in value for text in _texts(
            item.get("text") or item.get("body") or item.get("note") if isinstance(item, dict) else item)]
    return []


async def aggregate_notes(database, user):
    uid = user["user_id"]
    result = []
    sources = [
        ("sprint_reflections", "sprint", ("text",), "reflection_id"),
        ("commitments", "commitment", ("notes", "description"), "id"),
        ("sprint_logs", "sprint_log", ("notes", "reflection", "note"), "id"),
        ("room_session_notes", "room_note", ("text", "notes", "body"), "id"),
        ("private_notes", "private", ("text",), "id"),
    ]
    if user.get("enable_people"):
        sources.extend([
            ("contacts", "contact", ("notes",), "id"),
            ("contact_activities", "activity", ("body", "note", "summary"), "id"),
        ])
    for collection, source, fields, id_field in sources:
        async for row in database[collection].find({"user_id": uid}, {"_id": 0}):
            item_id = str(row.get(id_field) or row.get("completion_event_id") or "")
            if not item_id:
                continue
            seen = set()
            for field in fields:
                for index, text in enumerate(_texts(row.get(field))):
                    if text in seen:
                        continue
                    seen.add(text)
                    result.append({
                        "id": f"{source}:{item_id}:{field}:{index}",
                        "text": text, "source": source, "source_id": item_id,
                        "title": row.get("task_title") or row.get("title") or row.get("name") or "Note",
                        "person_id": row.get("contact_id") or (item_id if source == "contact" else None),
                        "commitment_id": row.get("commitment_id") or (item_id if source == "commitment" else None),
                        "created_at": _stamp(row.get("occurred_at") or row.get("created_at") or row.get("updated_at")),
                    })
    result.sort(key=lambda n: (n["created_at"], n["id"]), reverse=True)
    return result
