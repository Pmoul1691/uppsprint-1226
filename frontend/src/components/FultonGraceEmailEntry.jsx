import { useNavigate } from "react-router-dom";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import { useSiteBrand } from "@/context/SiteBrandContext";
import { SITE_BRANDS } from "@/lib/siteBrand";
import { PublicEntryFrame, Stage1Button } from "@/components/shared/Stage1Components";
import { PoweredByUpSprint } from "./PartnerAttribution";

export default function FultonGraceEmailEntry({ user, onLogout, brandOverride = SITE_BRANDS.fultongrace }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  const navigate = useNavigate();
  const signIn = async () => {
    if (user) await onLogout();
    navigate(`/auth?mode=login&redirect=${encodeURIComponent(isFultonGraceHost() ? "/" : "/join?program=fulton-grace")}`);
  };
  return <PublicEntryFrame title="This site is for Fulton Grace agents. Sign in with your @fultongrace.com email." brandOverride={brand} className="flex items-center" >
    <div>
      <p className="text-sm leading-6 text-[var(--ink-2)]">Your verified work email gives you access. No code is needed.</p>
      <Stage1Button onClick={signIn} variant="primary" className="mt-6 w-full" data-testid="fulton-grace-try-sign-in">{user ? "Sign out and try again" : "Sign in"}</Stage1Button>
      <p className="mt-4 text-xs text-[var(--ink-3)]">If your access was removed, ask Fulton Grace Leadership to restore it.</p>
      <PoweredByUpSprint className="mt-8 justify-center text-xs" />
    </div>
  </PublicEntryFrame>;
}
