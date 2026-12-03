import React from "react";
import { Link } from "react-router-dom";
import { BrandText, LogoMark } from "./Logo";

/**
 * NotFoundPage, catch-all for unmatched routes.
 *
 * Brand-voiced (Pete first-person, warm marketing palette). Always
 * routes the visitor SOMEWHERE useful rather than dead-ending. The two
 * options match the existing site CTAs so there's no new pattern to learn:
 * marketing visitors go to / (home), authed users get a "Back to dashboard"
 * link from the Open-app variant.
 *
 * Returns HTTP 200 (SPA-served) but visually communicates the page wasn't
 * found.
 */
const NotFoundPage = () => {
  const hasToken = (() => {
    try { return !!localStorage.getItem("ultradia-token"); } catch { return false; }
  })();

  return (
    <div
      className="theme-warm min-h-screen bg-[var(--bg-primary)] flex flex-col items-center justify-center px-6 text-center"
      data-testid="not-found-page"
    >
      <LogoMark className="h-14 w-14 mb-8 text-[var(--accent)]" />

      <p className="text-xs sm:text-sm tracking-[0.28em] uppercase text-[var(--accent)] font-semibold">
        404
      </p>

      <h1 className="mt-4 text-4xl sm:text-5xl lg:text-6xl text-[var(--text-primary)] font-semibold leading-[1.05] max-w-3xl">
        This room doesn't exist.
      </h1>

      <p className="mt-6 text-lg sm:text-xl text-[var(--text-secondary)] max-w-xl leading-[1.55]">
        The link might be expired, mistyped, or pointing somewhere I haven't built yet.
      </p>

      <div className="mt-10 flex flex-wrap gap-3 justify-center">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm sm:text-base font-medium bg-[var(--accent)] text-[var(--action-text)] hover:bg-[var(--accent-hover)] transition-colors shadow-sm"
          data-testid="not-found-home-btn"
        >
          <BrandText>Back to UpSprint.io</BrandText>
        </Link>
        <Link
          to={hasToken ? "/app" : "/rooms"}
          className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm sm:text-base font-medium bg-[var(--surface)] border border-[var(--border-light)] text-[var(--text-primary)] hover:bg-[var(--section-tint)] transition-colors"
          data-testid="not-found-secondary-btn"
        >
          {hasToken ? "Back to your dashboard" : "See live rooms"}
        </Link>
      </div>

      <p className="mt-12 text-xs text-[var(--text-muted)]">
        Need a hand? Email <a href="mailto:peter@1691inc.com" className="underline decoration-amber/40 hover:decoration-[var(--accent)]">peter@1691inc.com</a>
      </p>
    </div>
  );
};

export default NotFoundPage;
