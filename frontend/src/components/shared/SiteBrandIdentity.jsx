import { useSiteBrand } from '@/context/SiteBrandContext';

export default function SiteBrandIdentity({ brandOverride, className = '' }) {
  const inherited = useSiteBrand();
  const brand = brandOverride || inherited;
  return <span className={`inline-flex min-w-0 items-center gap-3 ${className}`}>
    <img src={brand.logo} alt="" className="h-8 w-8 shrink-0 object-contain" />
    <span className="font-display text-lg font-semibold">{brand.displayName}</span>
  </span>;
}
