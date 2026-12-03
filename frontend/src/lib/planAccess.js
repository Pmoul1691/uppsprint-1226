import { useQuery } from '@tanstack/react-query';
import { queryClient } from './queryClient';

const LEGACY_PAID_TIERS = new Set([
  'pro',
  'fullpro',
  'full_pro',
  'student',
  'team',
  'partner',
  'coaching',
  'trial',
]);

export const PRO_GATED_TABS = new Set([
  'Dashboard',
  'Sprint Rooms',
  'Schedule',
  'Coach',
  'Reports',
  'Experiences',
  'People',
  'Planning',
  'My Plan',
  'Sprint Plans',
  'Projects',
]);

const ACCOUNT_TABS = new Set(['Profile', 'Settings', 'Billing']);

export function requiresWorkspaceSubscription(user, tab = 'Focus') {
  return user?.requires_checkout === true
    && user?.oneday_cohort_member !== true
    && !ACCOUNT_TABS.has(tab);
}

/**
 * Entitlements from /api/auth/me are authoritative. The legacy checks only
 * keep already-active paid members working while older cached user objects
 * (or older auth responses) are still in circulation.
 */
export function hasProAccess(user) {
  if (typeof user?.entitlements?.pro === 'boolean') {
    return user.entitlements.pro;
  }

  const status = String(user?.subscription_status || '').toLowerCase();
  if (status !== 'active' && status !== 'trialing') return false;

  const tier = String(user?.subscription_tier || '').toLowerCase().replace(/[\s-]/g, '_');
  return LEGACY_PAID_TIERS.has(tier)
    || user?.is_permanent_pro === true
    || user?.is_permanent_member === true;
}

export function getProfilePlanLabel(user, profileTier, isOwnProfile = true) {
  const normalizedTier = String(profileTier || '').toLowerCase();
  if (isOwnProfile && user?.entitlements?.pro === false) return 'Free';
  if (isOwnProfile && hasProAccess(user)) {
    const status = String(user?.subscription_status || '').toLowerCase();
    const role = String(user?.role || user?.user_role || '').toLowerCase();
    const isOneDayMember = user?.oneday_cohort_member === true || role === 'oneday';
    const authTier = String(user?.subscription_tier || normalizedTier).toLowerCase();
    const hasPersonalSubscription = Boolean(user?.stripe_subscription_id || user?.stripe_customer_id)
      || (['active', 'trialing'].includes(status) && LEGACY_PAID_TIERS.has(authTier)
        && !user?.is_permanent_pro && !user?.is_permanent_member);
    if (isOneDayMember && !hasPersonalSubscription) {
      return 'Complimentary Pro';
    }
    return normalizedTier === 'coaching' ? 'Coaching' : 'Pro';
  }
  if (normalizedTier === 'pro') return 'Pro';
  if (normalizedTier === 'coaching') return 'Coaching';
  return 'Free';
}

export function canAccessAuthenticatedTab(user, tab) {
  if (requiresWorkspaceSubscription(user, tab)) return false;
  return !PRO_GATED_TABS.has(tab) || hasProAccess(user);
}

export function formatCommitmentAllowance(allowance, isPro = false) {
  if (isPro || allowance?.is_pro === true || allowance?.limit === null) {
    return 'Unlimited new Commitments today.';
  }
  if (!allowance || typeof allowance.remaining !== 'number') return null;
  const remaining = Math.max(0, allowance.remaining);
  const limit = typeof allowance.limit === 'number' ? allowance.limit : 3;
  const used = typeof allowance.used === 'number' ? allowance.used : limit - remaining;
  return `${remaining} of ${limit} new Commitments left today (${used}/${limit} used).`;
}

export function formatCommitmentReset(resetsAt, timezone) {
  if (!resetsAt) return null;
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return null;
  const options = {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  };
  try {
    return new Intl.DateTimeFormat(undefined, {
      ...options,
      timeZone: timezone || 'UTC',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(date);
  }
}

export function getCommitmentResetAt(allowance, quotaError) {
  return quotaError?.resetsAt
    || quotaError?.resets_at
    || quotaError?.detail?.resets_at
    || allowance?.resets_at
    || allowance?.reset_at
    || null;
}

export function getCommitmentTimezone(allowance, quotaError, fallbackTimezone) {
  return allowance?.timezone
    || allowance?.time_zone
    || allowance?.saved_timezone
    || quotaError?.detail?.timezone
    || quotaError?.detail?.time_zone
    || fallbackTimezone
    || undefined;
}

export function commitmentAllowanceQueryKey(user) {
  return ['commitment-allowance', user?.user_id || user?.id || 'me'];
}

export async function fetchCommitmentAllowance() {
  const apiUrl = process.env.REACT_APP_BACKEND_URL || '';
  const token = localStorage.getItem('ultradia-token');
  const response = await fetch(`${apiUrl}/api/commitments/allowance`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.detail;
    const message = typeof detail === 'string'
      ? detail
      : detail?.message || body?.message || `Could not load commitment allowance (${response.status}).`;
    const error = new Error(message);
    error.status = response.status;
    error.detail = detail;
    throw error;
  }
  return body;
}

export function useCommitmentAllowance(user) {
  return useQuery({
    queryKey: commitmentAllowanceQueryKey(user),
    queryFn: fetchCommitmentAllowance,
    enabled: !!localStorage.getItem('ultradia-token'),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function invalidateCommitmentAllowance(user) {
  return queryClient.invalidateQueries({
    queryKey: commitmentAllowanceQueryKey(user),
  });
}

export function getApiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const detail = error?.detail ?? error?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (detail && typeof detail === 'object' && typeof detail.message === 'string') {
    return detail.message;
  }
  if (typeof error?.message === 'string' && error.message.trim()) return error.message;
  return fallback;
}

export async function readApiError(response, fallback) {
  const body = await response.json().catch(() => ({}));
  const detail = body?.detail ?? body;
  const error = new Error(getApiErrorMessage({ detail }, fallback));
  error.status = response.status;
  error.detail = detail;
  error.code = detail && typeof detail === 'object' ? detail.code : undefined;
  return error;
}