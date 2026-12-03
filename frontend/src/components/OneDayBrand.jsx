// Compatibility for retired marketing adapters. Identity uses the same
// presentation primitive as every other site, never a bespoke OneDay lockup.
import SiteBrandIdentity from '@/components/shared/SiteBrandIdentity';
import { SITE_BRANDS } from '@/lib/siteBrand';
export default function OneDayBrand({ className = '' }) {
  return <SiteBrandIdentity brandOverride={SITE_BRANDS.oneday} className={className} />;
}
