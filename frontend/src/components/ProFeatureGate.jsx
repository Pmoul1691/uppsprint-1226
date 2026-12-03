import { useId } from 'react';
import { Link } from 'react-router-dom';
import { hasProAccess } from '@/lib/planAccess';
import { getProFeatureBenefit, PRO_PRICING_COPY, PRO_RETURN_LABEL, PRO_UPGRADE_CTA } from '@/lib/upgradeCopy';
import { mapProFeatureToUpgradeKey, trackUpgradeIntent } from '@/lib/upgradeIntentAnalytics';

export function ProFeatureGate({
  user,
  feature = 'this feature',
  children,
  compact = false,
  className = '',
  onReturn,
}) {
  const titleId = useId();
  if (hasProAccess(user)) return children || null;
  const benefit = getProFeatureBenefit(feature);

  return (
    <section
      className={`rounded-2xl border border-[var(--app-action)]/25 bg-[var(--app-action-dim)] ${compact ? 'p-4' : 'p-6 sm:p-8'} ${className}`}
      data-testid="pro-feature-gate"
      aria-labelledby={titleId}
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--app-action)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--app-on-action)]">
          Pro
        </span>
        <div className="min-w-0">
          <h2 id={titleId} className="font-semibold text-[var(--ink)]">
            {feature} is part of UpSprint Pro
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {benefit}
          </p>
            <p className="mt-2 text-xs text-[var(--text-secondary)]" data-testid="pro-feature-price">
            {PRO_PRICING_COPY}
          </p>
          <Link
            to="/pick-plan"
            onClick={() => trackUpgradeIntent({
              feature_key: mapProFeatureToUpgradeKey(feature),
              surface: 'feature_gate',
            })}
            state={{ from: typeof window === 'undefined' ? '/home' : `${window.location.pathname}${window.location.search}` }}
            data-testid="pro-feature-upgrade-link"
            className="mt-4 inline-flex items-center justify-center rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-[var(--app-action-hover)]"
          >
            {PRO_UPGRADE_CTA}
          </Link>
          <Link
            to="/focus"
            onClick={(event) => {
              if (onReturn) {
                event.preventDefault();
                onReturn();
              }
            }}
            data-testid="pro-feature-return"
            className="mt-3 block w-fit text-sm font-medium text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--ink)]"
          >
            {PRO_RETURN_LABEL}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function useProAccess(user) {
  return hasProAccess(user);
}

export default ProFeatureGate;