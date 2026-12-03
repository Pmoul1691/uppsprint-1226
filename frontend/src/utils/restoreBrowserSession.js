// A temporary API outage must not delete a still-valid saved sign-in.
export async function restoreBrowserSession(apiUrl) {
  let token = localStorage.getItem('ultradia-token');
  const check = (bearer) => fetch(`${apiUrl}/api/auth/me`, {
    credentials: 'include',
    ...(bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}),
  });
  let response = await check(token);
  const cookieNeedsRecovery = response.ok && response.headers?.get('X-Session-Recovery') === 'required';
  if (response.ok && !cookieNeedsRecovery) return response.json();
  if (!cookieNeedsRecovery && response.status !== 401) return null;

  // Explicit bearer credentials win. Recovery is a separate, same-origin POST,
  // so cookie credentials never silently authorize mutations as another member.
  {
    const recovered = await fetch(`${apiUrl}/api/auth/recover`, {
      method: 'POST', credentials: 'include',
    });
    if (recovered.ok) {
      const body = await recovered.json();
      if (body.token) {
        response = await check(body.token);
        if (response.ok) {
          const user = await response.json();
          localStorage.setItem('ultradia-token', body.token);
          return user;
        }
        if (response.status !== 401) return null;
      }
    } else if (recovered.status !== 401 && recovered.status !== 403) {
      return null;
    }
  }
  localStorage.removeItem('ultradia-token');
  return null;
}
