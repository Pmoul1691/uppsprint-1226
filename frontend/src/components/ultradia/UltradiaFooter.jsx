import React from "react";
import { Link } from "react-router-dom";
import { BrandWord, LogoMark } from "../Logo";
import OneDayBrand from "@/components/OneDayBrand";
import AeoFooterLinks from "./AeoFooterLinks";
import { FultonGraceLogo } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

const LINK = "min-h-11 inline-flex items-center text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors";
const PILL = "inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-5 py-2.5 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]";

// Secondary access keeps the primary public navigation focused.
const UltradiaFooter = ({ variant = "default", onStartFree }) => {
  const oneDay = variant === "oneday";
  const fultonGrace = !oneDay && isFultonGraceHost();
  return (
    <footer className="border-t border-[var(--line)] bg-[var(--canvas)]">
      <div className="max-w-[1240px] mx-auto px-6 py-12">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            {oneDay ? <OneDayBrand size="lg" /> : fultonGrace ? <FultonGraceLogo className="h-12 w-auto" /> : <LogoMark className="w-[30px] h-[30px] !text-[var(--app-action)]" />}
            <div>
              <p className="font-heading text-[var(--ink)] font-semibold text-base tracking-[-0.01em]">{fultonGrace ? "Fulton Grace Focus" : "Choose the work. Protect the time. Finish the Sprint."}</p>
              {fultonGrace ? null : oneDay ? (
                <p className="text-[var(--ink-3)] text-sm mt-1">UpSprint for OneDay is free. Use your invitation or access code to join the cohort.</p>
              ) : (
                <p className="text-[var(--ink-3)] text-sm mt-1">Try <BrandWord>UpSprint</BrandWord> free for 7 days. No card required. Subscribe to continue after your trial.</p>
              )}
            </div>
          </div>
          {oneDay ? (
            <button type="button" onClick={onStartFree} className={PILL} data-testid="footer-oneday-access">
              OneDay access
            </button>
          ) : (
            <Link to="/auth?mode=signup" className={PILL} data-testid="footer-start-free">
              {fultonGrace ? "Join Fulton Grace Focus" : "Start free"}
            </Link>
          )}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t border-[var(--line)] pt-8 text-sm">
          <p className="text-[var(--ink-3)]">
            © {new Date().getFullYear()} 1691 Inc. Built by Peter Moulton.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link to="/how-it-works" className={LINK} data-testid="footer-link-how-it-works">
              How it works
            </Link>
            {!oneDay && <Link to="/pricing#team-pricing" className={LINK} data-testid="footer-link-teams">
              For teams
            </Link>}
            <Link to="/method" className={LINK} data-testid="footer-link-method">
              Method
            </Link>
            <a href="/science" className={LINK} data-testid="footer-link-research">
              Research
            </a>
            <a href={oneDay ? "#oneday-access" : "/#pricing"} className={LINK} data-testid="footer-link-pricing">
              {oneDay ? "OneDay access" : "Pricing"}
            </a>
            <Link to="/blog" className={LINK} data-testid="footer-link-blog">
              Blog
            </Link>
            <Link to="/about" className={LINK} data-testid="footer-link-about">
              About
            </Link>
            <Link to="/privacy" className={LINK} data-testid="footer-link-privacy">
              Privacy
            </Link>
            <Link to="/terms" className={LINK} data-testid="footer-link-terms">
              Terms
            </Link>
            <Link to="/sms" className={LINK} data-testid="footer-link-sms">
              SMS Opt-In
            </Link>
          </nav>
        </div>
        {!oneDay && <AeoFooterLinks />}
      </div>
    </footer>
  );
};

export default UltradiaFooter;
