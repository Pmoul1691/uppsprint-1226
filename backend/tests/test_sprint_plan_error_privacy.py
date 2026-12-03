from datetime import date

import pytest

from services import sprint_plan_generator as generator


class _FailingChat:
    def __init__(self, **_kwargs):
        pass

    def with_model(self, *_args):
        return self

    async def send_message(self, *_args, **_kwargs):
        raise RuntimeError("private member goal and raw provider response")


@pytest.mark.asyncio
async def test_provider_failure_never_exposes_member_or_model_content(monkeypatch, caplog):
    monkeypatch.setattr(generator, "LlmChat", _FailingChat)
    monkeypatch.setattr(generator, "EMERGENT_LLM_KEY", "configured")

    with pytest.raises(generator.PlanGenerationError) as caught:
        await generator.generate_plan(
            goal="Private educational goal",
            goal_type="educational",
            target_date="2026-12-20",
            today=date(2026, 8, 30),
            days_per_week=4,
        )

    assert "private" not in str(caught.value).lower()
    assert "private member goal" not in caplog.text
    assert "raw provider response" not in caplog.text