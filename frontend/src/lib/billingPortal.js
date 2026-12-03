/**
 * Open the Stripe Customer Portal for the authenticated user.
 *
 * - Calls POST /api/subscription/portal with the user's JWT.
 * - Redirects the browser to the Stripe-hosted portal URL.
 * - If a lapsed user does not have a stripe_customer_id, the backend returns
 *   {requires_checkout: true} and we send them to /pick-plan.
 * - Permanent/team Pro members have no personal Stripe customer by design; they
 *   return {has_pro_access: true} and are never sent to Checkout.
 *
 * Returns null on success (because we redirected). Returns an error string on failure
 * so the caller can show a toast or banner.
 */
export async function openBillingPortal({ navigate, returnPath = '/app' } = {}) {
  const API = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  if (!token) {
    if (navigate) navigate('/auth');
    return 'Not signed in';
  }

  try {
    const res = await fetch(`${API}/api/subscription/portal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        return_url: window.location.origin + returnPath,
      }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.detail || 'Could not open billing portal';
    }

    const data = await res.json();

    if (data.has_pro_access) {
      return data.access_type === 'permanent'
        ? 'Your Permanent Pro access is active. No subscription or payment is required.'
        : 'Your Pro access is active. There is no personal subscription to manage.';
    }

    if (data.requires_checkout) {
      if (navigate) navigate('/pick-plan', { state: { reason: 'new_signup' } });
      else window.location.href = '/pick-plan';
      return null;
    }

    if (data.url) {
      window.location.href = data.url;
      return null;
    }

    return 'Portal session returned no URL';
  } catch (e) {
    return e.message || 'Network error opening billing portal';
  }
}
