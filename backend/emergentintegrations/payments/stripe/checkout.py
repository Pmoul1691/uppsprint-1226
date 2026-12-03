"""Stripe checkout status helper compatible with the Emergent `StripeCheckout` API.

Only the methods used by this codebase are implemented. They are backed by the
official `stripe` SDK.
"""

from dataclasses import dataclass
from typing import Optional


@dataclass
class CheckoutStatusResponse:
    status: str
    payment_status: str
    amount_total: Optional[int] = None
    currency: Optional[str] = None
    metadata: Optional[dict] = None


@dataclass
class CheckoutSessionRequest:
    amount: float = 0.0
    currency: str = "usd"
    success_url: str = ""
    cancel_url: str = ""
    metadata: Optional[dict] = None


@dataclass
class CheckoutSessionResponse:
    url: str
    session_id: str


class StripeCheckout:
    def __init__(self, api_key: Optional[str] = None, webhook_url: Optional[str] = None):
        self.api_key = api_key
        self.webhook_url = webhook_url

    def _client(self):
        import stripe

        stripe.api_key = self.api_key
        return stripe

    async def get_checkout_status(self, session_id: str) -> CheckoutStatusResponse:
        stripe = self._client()
        session = (await stripe.checkout.Session.retrieve_async(session_id)).to_dict()
        return CheckoutStatusResponse(
            status=session.get("status") or "",
            payment_status=session.get("payment_status") or "",
            amount_total=session.get("amount_total"),
            currency=session.get("currency"),
            metadata=dict(session.get("metadata") or {}),
        )

    async def create_checkout_session(
        self, request: CheckoutSessionRequest
    ) -> CheckoutSessionResponse:
        stripe = self._client()
        session = await stripe.checkout.Session.create_async(
            mode="payment",
            line_items=[
                {
                    "price_data": {
                        "currency": request.currency,
                        "product_data": {"name": "Payment"},
                        "unit_amount": int(round(request.amount * 100)),
                    },
                    "quantity": 1,
                }
            ],
            success_url=request.success_url,
            cancel_url=request.cancel_url,
            metadata=request.metadata or {},
        )
        return CheckoutSessionResponse(url=session.url, session_id=session.id)
