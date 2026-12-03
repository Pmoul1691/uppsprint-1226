import { useCallback, useEffect, useState } from 'react';

export async function smsOnboardingRequest(apiUrl, path = '', body) {
  const token = localStorage.getItem('ultradia-token');
  const response = await fetch(`${apiUrl}/api/sms/onboarding${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : "We couldn't save your text preferences.");
  }
  return data;
}

export default function useSmsOnboarding(userId, apiUrl) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!userId) return undefined;
    smsOnboardingRequest(apiUrl).then((data) => {
      if (!cancelled) setState({ userId, data });
    }).catch(() => {
      // An optional permission step must never keep someone out of their work.
      if (!cancelled) setState({ userId, data: null });
    });
    return () => { cancelled = true; };
  }, [userId, apiUrl]);
  const finish = useCallback(() => {
    setState((current) => current?.userId === userId ? null : current);
  }, [userId]);
  return { prompt: state?.userId === userId ? state.data : null, finish };
}
