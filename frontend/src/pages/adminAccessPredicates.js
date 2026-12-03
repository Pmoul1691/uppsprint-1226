export const hasCoachingClientAccess = (user) => Boolean(
  user?.coaching_status === 'active' ||
  user?.coaching_client_active ||
  user?.coach_id
);

export const hasPermanentProAccess = (user) => Boolean(
  user?.is_permanent_pro ||
  (
    user?.is_permanent_member &&
    user?.subscription_tier === 'pro' &&
    user?.coaching_entitlement !== 'complimentary'
  )
);