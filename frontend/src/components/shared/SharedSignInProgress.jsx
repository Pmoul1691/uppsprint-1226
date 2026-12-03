import { useSiteBrand } from '@/context/SiteBrandContext';
import { siteBrandStyle } from '@/lib/siteBrand';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';

export default function SharedSignInProgress({ brandOverride, message = 'Completing sign in…' }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  return <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-[var(--canvas)] px-6 text-center font-body text-[var(--ink)]" style={siteBrandStyle(brand)} aria-busy="true" data-testid="shared-sign-in-progress">
    <img src={brand.logo} alt={`${brand.displayName} logo`} className="h-12 w-auto max-w-64 object-contain" />
    <h1 className="font-display text-xl font-semibold">{brand.displayName}</h1>
    <p role="status" className="text-base text-[var(--ink-2)]">{message}</p>
    <PoweredByUpSprint />
  </main>;
}
