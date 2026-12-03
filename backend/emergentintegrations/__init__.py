"""Local compatibility shim for the proprietary `emergentintegrations` package.

The original package is distributed only through the Emergent platform's private
index and is not available on public PyPI. This shim reimplements the small
surface area that this codebase actually uses:

- ``emergentintegrations.llm.chat`` -> ``LlmChat`` / ``UserMessage``
- ``emergentintegrations.payments.stripe.checkout`` -> ``StripeCheckout``
"""

__all__ = []
