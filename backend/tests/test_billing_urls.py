import pytest
from fastapi import HTTPException

from services.billing_urls import trusted_billing_origin


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("https://upsprint.io/app?next=evil", "https://upsprint.io"),
        ("https://www.upsprint.io/pricing", "https://www.upsprint.io"),
        ("https://oneday.upsprint.io/", "https://oneday.upsprint.io"),
        ("http://localhost:3000/app", "http://localhost:3000"),
        ("http://127.0.0.1:5000", "http://127.0.0.1:5000"),
    ],
)
def test_trusted_billing_origin_normalizes_to_origin(monkeypatch, value, expected):
    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    assert trusted_billing_origin(value) == expected


@pytest.mark.parametrize(
    "value",
    [
        "https://evil.example",
        "javascript:alert(1)",
        "https://upsprint.io.evil.example",
        "https://user:pass@upsprint.io",
        "//upsprint.io",
    ],
)
def test_trusted_billing_origin_rejects_untrusted_values(monkeypatch, value):
    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    with pytest.raises(HTTPException) as exc:
        trusted_billing_origin(value)
    assert exc.value.status_code == 400


def test_production_requires_https_even_for_localhost(monkeypatch):
    monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    with pytest.raises(HTTPException):
        trusted_billing_origin("http://localhost:3000")