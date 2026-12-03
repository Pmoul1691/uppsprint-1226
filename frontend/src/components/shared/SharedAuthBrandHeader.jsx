import { Link } from 'react-router-dom';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';

export default function SharedAuthBrandHeader({ brandOverride }) {
  const resolvedBrand = useSiteBrand();
  const brand = brandOverride || resolvedBrand;
  return (
    <header className="border-b border-[var(--border-light)] bg-[var(--canvas)] px-6">
      <div className="mx-auto flex min-h-14 max-w-[640px] flex-wrap items-center justify-between gap-2">
        <Link
          to="/"
          aria-label={`${brand.displayName} home`}
          className="inline-flex min-h-11 items-center gap-3 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
          data-testid="auth-logo-home"
        >
          <img src={brand.logo} alt="" className="h-9 w-auto max-h-10 max-w-36 object-contain" />
          <span className="font-display text-base font-semibold text-[var(--ink)]">{brand.displayName}</span>
        </Link>
        <PoweredByUpSprint className="text-xs" />
      </div>
    </header>
  );
}
