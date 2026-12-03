import { Link } from "react-router-dom";
import { useSiteBrand } from "@/context/SiteBrandContext";
import { SITE_BRANDS } from "@/lib/siteBrand";
import SharedSignInProgress from "@/components/shared/SharedSignInProgress";
import { PublicEntryFrame } from "@/components/shared/Stage1Components";
import { Stage1Button, InlineError } from "@/components/shared/Stage1Components";
import { PoweredByUpSprint } from "./PartnerAttribution";

export const FULTON_GRACE_BRAND_STYLE = undefined;

export function FultonGraceLogo({ className = "h-[84px] w-auto", brandOverride = SITE_BRANDS.fultongrace }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  return (
    <img
      src={brand.logo}
      alt={`${brand.displayName} logo`}
      className={`max-w-full object-contain ${className}`}
      data-testid="fulton-grace-logo"
    />
  );
}

export function FultonGraceLoading({ message = "Opening Fulton Grace Focus…", brandOverride = SITE_BRANDS.fultongrace }) {
  return <div data-testid="fulton-grace-loading"><SharedSignInProgress brandOverride={brandOverride} message={message} /></div>;
}

export function FultonGraceAccessError({ onRetry, message = "We couldn’t verify your access.", detail = "Try again in a moment, or contact your organization administrator.", brandOverride = SITE_BRANDS.fultongrace }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  return <div data-testid="fulton-grace-access-error">
    <PublicEntryFrame title={message} description={detail} brandOverride={brand} className="flex items-center" >
      <div><InlineError>Access could not be confirmed.</InlineError>
      <Stage1Button type="button" variant="primary" onClick={onRetry} className="mt-5" data-testid="fulton-grace-access-retry">Try again</Stage1Button></div>
    </PublicEntryFrame>
  </div>;
}

export function FultonGraceNotFound({ brandOverride = SITE_BRANDS.fultongrace }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  return (
    <PublicEntryFrame title="This page isn’t here." description={`Return to ${brand.displayName}.`} brandOverride={brand} className="flex items-center" >
      <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-app-action px-5 text-sm font-semibold text-[var(--app-on-action)]" data-testid="fulton-grace-not-found">Go to workspace</Link>
      <PoweredByUpSprint className="mt-8" />
    </PublicEntryFrame>
  );
}
