def normalize_priority(value):
    key = str(value or "").strip().lower()
    return "High" if key in ("high", "peak") else "Low" if key == "low" else "Med"


def google_task_priority(task, default=None):
    """Google Tasks has no standard priority field. Honor explicit metadata or
    a Priority: label in notes. Absence must not wipe a local priority on sync."""
    import re
    value = task.get("priority")
    if value is not None:
        return {"1": "High", "2": "Med", "3": "Low"}.get(str(value), normalize_priority(value))
    match = re.search(r"\bpriority\s*:\s*(high|peak|medium|med|moderate|low)\b",
                      task.get("notes") or "", re.IGNORECASE)
    return normalize_priority(match.group(1)) if match else default


async def migrate_priorities(db):
    for old, new in (("high", "High"), ("peak", "High"), ("medium", "Med"),
                     ("med", "Med"), ("moderate", "Med"), ("low", "Low")):
        await db.commitments.update_many({"priority": old}, {"$set": {"priority": new}})
