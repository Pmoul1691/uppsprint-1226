import {
  canAccessAuthenticatedTab,
  formatCommitmentAllowance,
  formatCommitmentReset,
  getCommitmentResetAt,
  getCommitmentTimezone,
  getProfilePlanLabel,
  hasProAccess,
  requiresWorkspaceSubscription,
} from './planAccess';
import {
  getIncludedAccessLabels,
  getProFeatureBenefit,
  PRO_PRICING_COPY,
  PRO_RETURN_LABEL,
  PRO_UPGRADE_CTA,
} from './upgradeCopy';

describe('Free and Pro access rules', () => {
  test('expired standard accounts need a subscription, but retain account rights', () => {
    const expired = { requires_checkout: true, entitlements: { pro: false } };
    for (const tab of ['Focus', 'Home', 'Commitments', 'Dashboard', 'Sprint Rooms', 'Schedule']) {
      expect(requiresWorkspaceSubscription(expired, tab)).toBe(true);
      expect(canAccessAuthenticatedTab(expired, tab)).toBe(false);
    }
    for (const tab of ['Settings', 'Billing', 'Profile']) {
      expect(requiresWorkspaceSubscription(expired, tab)).toBe(false);
      expect(canAccessAuthenticatedTab(expired, tab)).toBe(true);
    }
    expect(requiresWorkspaceSubscription({ ...expired, oneday_cohort_member: true })).toBe(false);
    expect(requiresWorkspaceSubscription({ requires_checkout: false })).toBe(false);
    expect(requiresWorkspaceSubscription(null)).toBe(false);
  });
  test('uses server entitlements as authoritative, including an explicit Free response', () => {
    expect(hasProAccess({ entitlements: { pro: false }, subscription_status: 'active', subscription_tier: 'pro' })).toBe(false);
    expect(hasProAccess({ entitlements: { pro: true }, subscription_status: 'canceled' })).toBe(true);
  });

  test('preserves active legacy paid members while refusing lapsed tiers', () => {
    ['pro', 'student', 'team', 'partner', 'coaching', 'trial'].forEach((tier) => {
      expect(hasProAccess({ subscription_status: 'active', subscription_tier: tier })).toBe(true);
    });
    expect(hasProAccess({ subscription_status: 'expired', subscription_tier: 'pro' })).toBe(false);
    expect(hasProAccess({ subscription_status: 'active', subscription_tier: 'free' })).toBe(false);
  });

  test('keeps Free Today, Commitments, Account and Preferences available while gating paid destinations', () => {
    const freeUser = { entitlements: { pro: false } };
    ['Focus', 'Commitments', 'Profile', 'Settings'].forEach((tab) => {
      expect(canAccessAuthenticatedTab(freeUser, tab)).toBe(true);
    });
    ['Dashboard', 'Sprint Rooms', 'Coach', 'Projects'].forEach((tab) => {
      expect(canAccessAuthenticatedTab(freeUser, tab)).toBe(false);
    });
    expect(canAccessAuthenticatedTab({ entitlements: { pro: true } }, 'Sprint Rooms')).toBe(true);
  });

  test('formats the daily new-commitment quota without refunding completed work', () => {
    expect(formatCommitmentAllowance({ is_pro: false, limit: 3, used: 2, remaining: 1 })).toBe(
      '1 of 3 new Commitments left today (2/3 used).'
    );
    expect(formatCommitmentAllowance({ is_pro: false, limit: 3, used: 3, remaining: 0 })).toBe(
      '0 of 3 new Commitments left today (3/3 used).'
    );
    expect(formatCommitmentAllowance({ is_pro: true, limit: null }, true)).toBe('Unlimited new Commitments today.');
  });

  test('shows a feature-specific benefit and the approved member pricing', () => {
    expect(getProFeatureBenefit('shared Sprint Rooms')).toMatch(/live coworking rooms/);
    expect(getProFeatureBenefit('Google Tasks integrations')).toMatch(/Import and sync/);
    expect(getProFeatureBenefit('unlimited new Commitments')).toMatch(/as many new Commitments/);
    expect(PRO_PRICING_COPY).toBe('Pro is $29/month or $265/year.');
    expect(PRO_UPGRADE_CTA).toBe('Upgrade to Pro');
    expect(PRO_RETURN_LABEL).toMatch(/Today and your timer/);
  });

  test('formats the quota reset in the saved allowance timezone and accepts quota-error resetAt', () => {
    const resetAt = '2026-10-02T05:00:00Z';
    expect(getCommitmentResetAt({ resets_at: resetAt, timezone: 'America/Chicago' }, null)).toBe(resetAt);
    const label = formatCommitmentReset(resetAt, 'America/Chicago');
    expect(label).toContain('12:00 AM');
    expect(label).toContain('CDT');
    expect(getCommitmentResetAt({}, { resetsAt: resetAt })).toBe(resetAt);
    expect(getCommitmentResetAt({}, { detail: { resets_at: resetAt } })).toBe(resetAt);
    expect(getCommitmentTimezone({ timezone: 'America/Chicago' })).toBe('America/Chicago');
    expect(getCommitmentTimezone({}, { detail: { time_zone: 'America/Chicago' } })).toBe('America/Chicago');
    expect(getCommitmentTimezone({}, { resetsAt: resetAt }, 'America/Chicago')).toBe('America/Chicago');
    expect(formatCommitmentReset(resetAt, undefined)).toContain('5:00 AM');
    expect(formatCommitmentReset('not-a-date', 'America/Chicago')).toBeNull();
  });

  test('labels included OneDay Pro and trials accurately and keeps other included access separate from paid members', () => {
    expect(getIncludedAccessLabels({ access_type: 'oneday', tier: 'pro', has_pro_access: true, has_subscription: false })).toEqual({
      title: 'Complimentary Pro',
      included: 'Your Pro access is included with OneDay.',
      detail: 'OneDay includes Pro access. No payment or personal subscription is required.',
      status: 'included',
    });
    expect(getIncludedAccessLabels({ access_type: 'permanent', tier: 'pro' }).title).toBe('Permanent Pro');
    expect(getIncludedAccessLabels({
      access_type: 'trial',
      has_pro_access: true,
      has_subscription: false,
      trial_expires_at: '2026-10-02T05:00:00Z',
    })).toEqual({
      title: 'Pro trial',
      included: 'Your Pro trial is active.',
      detail: 'Your trial ends October 2, 2026. Pro access returns to Free after the trial unless you choose a paid plan.',
      status: 'trialing',
    });
  });

  test('uses authoritative own-profile entitlements and OneDay fields without mislabeling paid accounts', () => {
    expect(getProfilePlanLabel({
      entitlements: { pro: true }, oneday_cohort_member: true, subscription_status: 'none',
    }, 'free')).toBe('Complimentary Pro');
    expect(getProfilePlanLabel({
      entitlements: { pro: true }, role: 'oneday', subscription_status: 'none',
    }, 'free')).toBe('Complimentary Pro');
    expect(getProfilePlanLabel({
      entitlements: { pro: true }, oneday_cohort_member: true, subscription_status: 'active', subscription_tier: 'free',
    }, 'free')).toBe('Complimentary Pro');
    expect(getProfilePlanLabel({
      entitlements: { pro: true }, oneday_cohort_member: true, subscription_status: 'active', subscription_tier: 'pro',
    }, 'free')).toBe('Pro');
    expect(getProfilePlanLabel({
      entitlements: { pro: false }, oneday_cohort_member: true,
    }, 'pro')).toBe('Free');
    expect(getProfilePlanLabel({
      entitlements: { pro: false }, subscription_tier: 'coaching',
    }, 'coaching')).toBe('Free');
    expect(getProfilePlanLabel({
      entitlements: { pro: true }, oneday_cohort_member: true,
    }, 'free', false)).toBe('Free');
  });
});