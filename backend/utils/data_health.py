"""Shared data-health helpers.

Mongo docs can drift from their Pydantic schema (legacy rows, partial writes).
A FastAPI ``response_model=List[X]`` over such docs fails the *entire* response
(500) if a single doc is invalid. These helpers validate per-document so one
bad row can't break a whole list, and power the admin data-health report/repair.

A doc is classified as:
  - ``ok``          : validates as stored.
  - ``recoverable`` : a non-optional field was stored as ``null``; stripping the
                      null keys lets the schema default apply. Repaired by
                      ``$unset``-ing those keys so the default applies on read.
  - ``broken``      : still invalid after stripping nulls (e.g. a required field
                      is missing, or a non-null value has the wrong type).
                      Reported only — never auto-modified.

Logging/reporting only ever surfaces offending field *names*, never the raw
user-entered values (Pydantic embeds those in ``str(error)``).
"""

from functools import lru_cache
from typing import Any, Dict, List, Tuple, Type

from pydantic import BaseModel, ValidationError

from models.schemas import Commitment


def _doc_id(doc: Dict[str, Any]) -> str:
    return doc.get("id") or str(doc.get("_id", "?"))


def _error_fields(err: ValidationError) -> List[str]:
    return sorted({str(e["loc"][0]) for e in err.errors() if e.get("loc")})


@lru_cache(maxsize=None)
def _safe_default_fields(model: Type[BaseModel]) -> frozenset:
    """Fields safe to auto-recover by ``$unset``: those with a *static* default.

    Excludes required fields and default_factory fields (e.g. ``id`` /
    ``created_at`` / ``updated_at``). Unsetting a factory-backed null field would
    make every subsequent read fabricate a fresh value (new uuid / "now"), so
    those are never generically repaired — they are reported as broken instead.
    """
    return frozenset(
        name
        for name, f in model.model_fields.items()
        if not f.is_required() and f.default_factory is None
    )


def validate_docs(
    model: Type[BaseModel], docs: List[Dict[str, Any]]
) -> Tuple[List[BaseModel], List[Dict[str, Any]]]:
    """Validate raw Mongo docs, recovering legacy nulls via default fallback.

    Returns ``(valid, problems)`` where ``valid`` is a list of model instances
    (null keys stripped so defaults apply) and ``problems`` is a list of
    ``{"id", "fields"}`` for docs that are invalid even after stripping nulls.
    """
    valid: List[BaseModel] = []
    problems: List[Dict[str, Any]] = []
    for doc in docs:
        cleaned = {k: v for k, v in doc.items() if v is not None}
        try:
            valid.append(model(**cleaned))
        except ValidationError as e:
            problems.append({"id": _doc_id(doc), "fields": _error_fields(e)})
    return valid, problems


def analyze_doc(model: Type[BaseModel], doc: Dict[str, Any]) -> Dict[str, Any]:
    """Classify a single doc as ok / recoverable / broken.

    For ``recoverable`` docs, ``unset_fields`` lists the null keys that should be
    unset so the schema default applies. For ``broken`` docs, ``error_fields``
    lists the offending field names (no raw values).
    """
    doc_id = _doc_id(doc)
    try:
        model(**doc)
        return {"id": doc_id, "status": "ok", "unset_fields": [], "error_fields": []}
    except ValidationError as raw_err:
        raw_fields = _error_fields(raw_err)

    null_keys = {k for k, v in doc.items() if v is None}
    cleaned = {k: v for k, v in doc.items() if v is not None}
    try:
        model(**cleaned)
    except ValidationError as stripped_err:
        return {
            "id": doc_id,
            "status": "broken",
            "unset_fields": [],
            "error_fields": _error_fields(stripped_err),
        }

    # Stripping nulls validates. Only auto-recover null fields backed by a
    # *static* default; null fields backed by a default_factory (id,
    # created_at, updated_at) or otherwise unsafe are reported as broken rather
    # than persisted (unsetting them would make each read fabricate a value).
    offending_null = set(raw_fields) & null_keys
    unsafe = offending_null - _safe_default_fields(model)
    if unsafe:
        return {
            "id": doc_id,
            "status": "broken",
            "unset_fields": [],
            "error_fields": sorted(offending_null),
        }
    return {
        "id": doc_id,
        "status": "recoverable",
        "unset_fields": sorted(offending_null),
        "error_fields": raw_fields,
    }


def summarize_health(
    model: Type[BaseModel], docs: List[Dict[str, Any]], sample_cap: int = 50
) -> Dict[str, Any]:
    """Aggregate analyze_doc over a collection into a report-friendly summary."""
    ok = recoverable = broken = 0
    recoverable_sample: List[Dict[str, Any]] = []
    broken_sample: List[Dict[str, Any]] = []
    for doc in docs:
        a = analyze_doc(model, doc)
        if a["status"] == "ok":
            ok += 1
        elif a["status"] == "recoverable":
            recoverable += 1
            if len(recoverable_sample) < sample_cap:
                recoverable_sample.append({"id": a["id"], "fields": a["unset_fields"]})
        else:
            broken += 1
            if len(broken_sample) < sample_cap:
                broken_sample.append({"id": a["id"], "fields": a["error_fields"]})
    return {
        "ok": ok,
        "recoverable": recoverable,
        "broken": broken,
        "recoverable_sample": recoverable_sample,
        "broken_sample": broken_sample,
    }


# Collections that have an enforceable schema worth scanning. Only commitments
# has a hard read contract today; the registry keeps adding more trivial.
DATA_HEALTH_REGISTRY: Dict[str, Type[BaseModel]] = {
    "commitments": Commitment,
}
