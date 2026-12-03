export const PRO_PRICING_COPY = 'Pro is $29/month or $265/year.';
export const PRO_UPGRADE_CTA = 'Upgrade to Pro';
export const PRO_RETURN_LABEL = 'Back to Today and your timer';

export function getProFeatureBenefit(feature) {
  const featureBenefits = {
    'Progress and Results': 'See your completed Commitments, Sprints, logged focus time, and check-ins together.',
    'Results and reports': 'Review the work you finished and the focus time you logged.',
    'the AI Coach': 'Get help choosing a concrete next step for your next Commitment.',
    'connected app integrations': 'Connect Google Calendar and Google Tasks to plan your Sprints and sync Commitments.',
    'shared room scheduling': 'Plan a coworking session and invite others to focus with you.',
    'Sprint Rooms': 'Work alongside other members in scheduled and live coworking rooms.',
    'joining Sprint Rooms': 'Join scheduled coworking sessions and focus alongside other members.',
    'shared Sprint Rooms': 'Join live coworking rooms while keeping your personal Sprint timer.',
    'shared Sprint Rooms for focused coworking': 'Join live coworking rooms while keeping your personal Sprint timer.',
    'Google Tasks integrations': 'Import and sync your Google Tasks with your Commitments.',
    'Google Tasks': 'Import and sync your Google Tasks with your Commitments.',
    'calendar integrations': 'Connect your calendar to plan Sprints around your schedule.',
    'unlimited new Commitments': 'Create as many new Commitments as your work requires.',
  };
  return featureBenefits[feature] || `Use ${feature.toLowerCase()} in your workday.`;
}

function titleCase(value) {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function getIncludedAccessLabels(data) {
  if (data?.access_type === 'trial') {
    const expiration = formatTrialExpiry(data.trial_expires_at);
    return {
      title: 'Pro trial',
      included: 'Your Pro trial is active.',
      detail: expiration
        ? `Your trial ends ${expiration}. Pro access returns to Free after the trial unless you choose a paid plan.`
        : 'When your trial ends, Pro access returns to Free unless you choose a paid plan.',
      status: 'trialing',
    };
  }
  if (data?.access_type === 'oneday') {
    return {
      title: 'Complimentary Pro',
      included: 'Your Pro access is included with OneDay.',
      detail: 'OneDay includes Pro access. No payment or personal subscription is required.',
      status: 'included',
    };
  }
  return {
    title: data?.access_type === 'permanent'
      ? `Permanent ${titleCase(data.tier || 'pro')}`
      : titleCase(data?.tier || 'pro'),
    included: data?.access_type === 'team'
      ? 'Your Pro access is included with your team.'
      : 'No subscription payment is required.',
    detail: data?.access_type === 'permanent'
      ? 'Your complimentary Pro access does not expire, and you will not be charged.'
      : 'There is no personal Stripe subscription or card for you to manage.',
    status: 'active',
  };
}

function formatTrialExpiry(value) {
  if (!value) return null;
  const date = typeof value === 'number'
    ? new Date(value < 1e12 ? value * 1000 : value)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}