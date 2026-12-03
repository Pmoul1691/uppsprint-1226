import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { LogoMark } from "../Logo";
import OneDayBrand from "@/components/OneDayBrand";
import { FultonGraceLogo } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import { PoweredByUpSprint } from "@/components/PartnerAttribution";

const PublicNavLink = ({ link, mobile = false, onClick }) => {
  const className = mobile
    ? "min-h-11 inline-flex items-center text-[var(--ink-2)] text-base font-medium"
    : "min-h-11 inline-flex items-center text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors text-sm font-medium";
  const testId = mobile ? `${link.testid}-mobile` : link.testid;

  if (link.href) {
    return (
      <a href={link.href} onClick={onClick} className={className} data-testid={testId}>
        {link.label}
      </a>
    );
  }

  return (
    <Link to={link.to} onClick={onClick} className={className} data-testid={testId}>
      {link.label}
    </Link>
  );
};

/**
 * Shared public navigation. Research is a secondary "Why it works" link;
 * Method and Blog remain available in the footer.
 */
const UltradiaNav = ({ user, onSignIn, onStartFree, variant = "default", onMenuChange, showPoweredBy = false }) => {
  const oneDay = variant === "oneday";
  const fultonGrace = !oneDay && isFultonGraceHost();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const updateScrolled = () => setScrolled(window.scrollY > 0);
    updateScrolled();
    window.addEventListener("scroll", updateScrolled, { passive: true });
    return () => window.removeEventListener("scroll", updateScrolled);
  }, []);

  useEffect(() => {
    onMenuChange?.(open);
  }, [open, onMenuChange]);

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        document.querySelector('[data-testid="nav-mobile-toggle"]')?.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  const handleStartFree = () => {
    setOpen(false);
    if (typeof onStartFree === "function") return onStartFree();
    if (user) return navigate("/app");
    return navigate("/auth?mode=signup");
  };

  const handleSignIn = () => {
    setOpen(false);
    if (typeof onSignIn === "function") return onSignIn();
    return navigate("/auth?mode=login");
  };

  const links = [
    ...(oneDay
      ? [
          { href: "#product-overview", label: "How it works", testid: "nav-link-how-it-works" },
          { to: "/science", label: "Why it works", testid: "nav-link-research" },
          { href: "#method", label: "The method", testid: "nav-link-method" },
          { href: "#oneday-access", label: "Join OneDay free", testid: "nav-link-oneday-access" },
        ]
      : [
          { to: "/how-it-works", label: "How it works", testid: "nav-link-how-it-works" },
          { to: "/science", label: "Why it works", testid: "nav-link-research" },
          { href: "/#pricing", label: "Pricing", testid: "nav-link-pricing" },
          { href: "/#team-pricing", label: "For teams", testid: "nav-link-teams" },
        ]),
  ];

  return (
    <header className="sticky top-0 z-40 bg-[var(--canvas)]">
      <div className="relative mx-auto flex h-14 max-w-[1240px] items-center justify-between px-6">
        <div className="flex min-w-0 flex-col items-start">
          <Link to={oneDay ? "/oneday" : "/"} className="flex min-h-11 items-center gap-2.5 text-[var(--ink)]" data-testid={oneDay ? "nav-home-oneday" : "nav-home-bloom"}>
            {oneDay ? <OneDayBrand size="md" /> : fultonGrace ? <FultonGraceLogo className="h-10 w-auto" /> : <>
              <LogoMark className="w-[30px] h-[30px] !text-[var(--app-action)]" />
              <span className="font-heading text-xl leading-none tracking-[-0.02em] font-semibold">
                UpSprint<span className="text-[var(--app-action)]">.io</span>
              </span>
            </>}
          </Link>
          {(oneDay || fultonGrace || showPoweredBy) && <PoweredByUpSprint className="ml-1 mt-0.5 text-[10px] leading-3" />}
        </div>

        <nav aria-label="Main" className="hidden lg:flex items-center gap-7">
          {links.map((l) => (
            <PublicNavLink key={l.to || l.href} link={l} onClick={() => setOpen(false)} />
          ))}
          {user?.is_team_admin && (
            <Link
              to="/team"
              className="min-h-11 inline-flex items-center text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors text-sm font-medium"
              data-testid="nav-link-team"
            >
              Team
            </Link>
          )}
          {user ? (
            <button
              onClick={() => {
                if (oneDay && user?.oneday_cohort_member !== true) return handleStartFree();
                navigate(oneDay ? "/oneday" : "/app");
              }}
              className="min-h-11 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-[22px] py-2.5 text-sm text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
              data-testid="nav-open-app-btn"
            >
              {oneDay ? (user?.oneday_cohort_member === true ? "Open OneDay space" : "Join OneDay free") : fultonGrace ? "Open Fulton Grace Focus" : "Open app"}
            </button>
          ) : (
            <>
              <button
                onClick={handleSignIn}
                className="min-h-11 px-1.5 py-2.5 text-[var(--ink-2)] hover:text-[var(--ink)] text-sm font-medium transition-colors"
                data-testid="nav-signin-btn"
              >
                Sign in
              </button>
              <button
                onClick={handleStartFree}
                className="min-h-11 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-[22px] py-2.5 text-sm text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                data-testid="nav-start-free-btn"
              >
                {oneDay ? "Create free account" : fultonGrace ? "Join Fulton Grace Focus" : "Start free trial"}
              </button>
            </>
          )}
        </nav>

        <button
          className="min-h-11 min-w-11 lg:hidden p-2 text-[var(--ink)]"
          onClick={() => setOpen((v) => !v)}
          data-testid="nav-mobile-toggle"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-navigation"
        >
          {open
            ? <X size={24} strokeWidth={1.5} aria-hidden="true" />
            : <Menu size={24} strokeWidth={1.5} aria-hidden="true" />}
        </button>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-px ${scrolled ? "bg-[var(--line)]" : "bg-transparent"}`}
        />
      </div>

      <nav
        id="mobile-navigation"
        aria-label="Mobile navigation"
        hidden={!open}
        className="lg:hidden border-t border-[var(--line)] bg-[var(--canvas)]"
      >
          <div className="px-6 py-4 flex flex-col gap-4">
            {links.map((l) => (
              <PublicNavLink
                key={l.to || l.href}
                link={l}
                mobile
                onClick={() => setOpen(false)}
              />
            ))}
            {user?.is_team_admin && (
              <Link
                to="/team"
                onClick={() => setOpen(false)}
                className="min-h-11 inline-flex items-center text-[var(--ink-2)] text-base font-medium"
                data-testid="nav-link-team-mobile"
              >
                Team
              </Link>
            )}
            {user ? (
              <button
                  onClick={() => {
                    setOpen(false);
                    if (oneDay && user?.oneday_cohort_member !== true) return handleStartFree();
                    navigate(oneDay ? "/oneday" : "/app");
                  }}
                className="min-h-11 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-5 py-2.5 text-sm text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                data-testid="nav-mobile-open-app-btn"
              >
                {oneDay ? (user?.oneday_cohort_member === true ? "Open OneDay space" : "Join OneDay free") : fultonGrace ? "Open Fulton Grace Focus" : "Open app"}
              </button>
            ) : (
              <>
                <button
                  onClick={handleSignIn}
                  className="min-h-11 text-left text-[var(--ink-2)] text-base font-medium"
                  data-testid="nav-mobile-signin-btn"
                >
                  Sign in
                </button>
                <button
                  onClick={handleStartFree}
                  className="min-h-11 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-5 py-2.5 text-sm text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                  data-testid="nav-mobile-start-free-btn"
                >
                  {oneDay ? "Create free account" : fultonGrace ? "Join Fulton Grace Focus" : "Start free trial"}
                </button>
              </>
            )}
          </div>
      </nav>
    </header>
  );
};

export default UltradiaNav;
