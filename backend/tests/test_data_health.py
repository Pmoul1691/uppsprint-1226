from utils.data_health import validate_docs, analyze_doc, summarize_health
from models.schemas import Commitment


def _base(**over):
    d = {"id": "c1", "user_id": "u1", "title": "Task"}
    d.update(over)
    return d


def test_valid_doc_passes():
    valid, problems = validate_docs(Commitment, [_base()])
    assert len(valid) == 1
    assert problems == []


def test_null_nonoptional_recovers_via_default():
    valid, problems = validate_docs(Commitment, [_base(estimated_minutes=None)])
    assert len(valid) == 1
    assert problems == []
    assert valid[0].estimated_minutes == 45


def test_missing_required_is_reported():
    valid, problems = validate_docs(
        Commitment, [{"id": "c2", "user_id": "u1", "title": None}]
    )
    assert valid == []
    assert problems and "title" in problems[0]["fields"]


def test_analyze_ok():
    a = analyze_doc(Commitment, _base())
    assert a["status"] == "ok"
    assert a["unset_fields"] == []


def test_analyze_recoverable_lists_null_fields():
    a = analyze_doc(Commitment, _base(estimated_minutes=None, sprint_slot=None))
    assert a["status"] == "recoverable"
    assert set(a["unset_fields"]) == {"estimated_minutes", "sprint_slot"}


def test_analyze_broken_for_missing_required():
    a = analyze_doc(Commitment, {"id": "c3", "user_id": "u1", "title": None})
    assert a["status"] == "broken"
    assert "title" in a["error_fields"]


def test_analyze_never_leaks_raw_values():
    a = analyze_doc(Commitment, _base(estimated_minutes="SECRET-STRING-123"))
    assert "estimated_minutes" in a["error_fields"]
    assert "SECRET-STRING-123" not in str(a)


def test_null_default_factory_fields_are_broken_not_recovered():
    # id / created_at / updated_at use default_factory: a null must NOT be
    # auto-repaired by $unset (reads would fabricate a fresh value each time).
    for field in ("created_at", "updated_at", "id"):
        a = analyze_doc(Commitment, _base(**{field: None}))
        assert a["status"] == "broken", f"{field} should not be auto-repaired"
        assert field in a["error_fields"]
        assert a["unset_fields"] == []


def test_mixed_safe_and_unsafe_nulls_is_broken():
    a = analyze_doc(Commitment, _base(estimated_minutes=None, created_at=None))
    assert a["status"] == "broken"
    assert "created_at" in a["error_fields"]
    assert a["unset_fields"] == []


def test_summarize_counts():
    docs = [
        _base(id="a"),
        _base(id="b", estimated_minutes=None),
        {"id": "c", "user_id": "u1", "title": None},
    ]
    s = summarize_health(Commitment, docs)
    assert s["ok"] == 1
    assert s["recoverable"] == 1
    assert s["broken"] == 1
    assert s["recoverable_sample"][0]["id"] == "b"
