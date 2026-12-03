import { useState } from "react";
import { FultonGraceLogo } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

const BOOK_NAME = "Your First Day With Your Other Brain";

function BookDownloadPage() {
  const fultonGrace = isFultonGraceHost();
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (pending) return;

    setPending(true);
    setError("");

    try {
      const response = await fetch("/api/leads/pdf-download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: firstName.trim(),
          email: email.trim(),
          source: "book-download",
          pdf_name: BOOK_NAME,
        }),
      });

      let result = null;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (!response.ok || result?.status !== "success") {
        throw new Error("We couldn't send the guide just yet. Please try again.");
      }

      setSubmitted(true);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "We couldn't send the guide just yet. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div
      className="theme-warm min-h-[100dvh] overflow-x-hidden bg-[var(--bg-primary)] text-[color:var(--text-primary)]"
      data-testid="book-page"
    >
      <header className="border-b border-[color:var(--border-light)] px-5 sm:px-8">
        <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between">
          <a
            href="/"
            className="inline-flex items-center gap-2.5 rounded-sm font-sans text-lg font-semibold tracking-[-0.04em] text-[color:var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
            aria-label={fultonGrace ? "Fulton Grace Focus home" : "UpSprint home"}
            data-testid="book-home-link"
          >
            {fultonGrace ? <FultonGraceLogo className="h-9 w-auto" /> : <><img src="/upsprint-logo-red-dots.svg" alt="" className="h-7 w-7" />UpSprint</>}
          </a>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-[color:var(--border-light)] px-5 pb-16 pt-14 sm:px-8 sm:pb-24 sm:pt-20">
          <div className="pointer-events-none absolute -right-36 -top-28 h-[30rem] w-[30rem] rounded-full bg-[var(--accent-dim)] opacity-70 blur-3xl" aria-hidden="true" />
          <div className="relative mx-auto grid max-w-6xl gap-14 lg:grid-cols-[1.02fr_0.78fr] lg:items-center lg:gap-20">
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-[color:var(--accent)]">FREE WITH THE 90 MINUTE BUSINESS PLAN</p>
              <h1 className="mt-6 max-w-3xl font-display text-[clamp(2.6rem,6vw,5.25rem)] font-medium leading-[0.99] tracking-[-0.055em] text-[color:var(--text-primary)]">
                Your First Day With Your Other Brain
              </h1>
              <p className="mt-7 max-w-2xl text-base leading-7 text-[color:var(--text-secondary)] sm:text-lg sm:leading-8">
                The book tells you to hand the eighty percent to your other brain. This is how you start. One day, one exercise at a time, until it&apos;s doing the work you used to do at 11pm.
              </p>
            </div>

            <div className="relative mx-auto w-full max-w-[26rem]">
              <div className="absolute -inset-5 rounded-[2rem] bg-[var(--accent-dim)] opacity-60 blur-2xl" aria-hidden="true" />
              <div className="relative overflow-hidden rounded-[1.6rem] border border-[color:var(--border-light)] bg-[var(--surface)] p-7 shadow-[var(--shadow-lg)] sm:p-9">
                <div className="flex aspect-[0.83] flex-col justify-between overflow-hidden rounded-[1.1rem] bg-[var(--bg-dark)] p-6 text-[color:var(--surface)] sm:p-8">
                  <div className="flex items-center justify-between">
                    <span className="text-[0.6rem] font-bold uppercase tracking-[0.2em] text-[#e8a29c]">THE 90 MINUTE BUSINESS PLAN</span>
                    <span className="font-mono text-[0.65rem] text-[#c4d1d2]">01 / 01</span>
                  </div>
                  <div className="relative">
                    <div className="absolute -right-7 -top-16 h-36 w-36 rounded-full border border-[#e8a29c]/35" aria-hidden="true" />
                    <div className="absolute -right-2 -top-11 h-24 w-24 rounded-full border border-[#e8a29c]/25" aria-hidden="true" />
                    <p className="relative max-w-[13rem] font-display text-4xl font-medium leading-[0.98] tracking-[-0.05em] sm:text-[2.8rem]">
                      Your First Day With Your Other Brain
                    </p>
                  </div>
                  <div className="flex items-end justify-between border-t border-white/15 pt-4">
                    <span className="text-xs font-semibold tracking-wide">Pete Moulton</span>
                    <span className="text-[0.6rem] uppercase tracking-[0.18em] text-[#c4d1d2]">UpSprint</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="px-5 py-16 sm:px-8 sm:py-24" aria-labelledby="book-inside-heading">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.72fr_1.28fr] lg:gap-24">
            <div>
              <h2 id="book-inside-heading" className="mt-4 font-display text-3xl font-medium tracking-[-0.04em] sm:text-4xl">What&apos;s inside</h2>
            </div>
            <ul className="divide-y divide-[color:var(--border-light)]">
              <li className="grid gap-2 py-6 first:pt-0 sm:grid-cols-[2.5rem_1fr] sm:gap-5">
                <span className="font-mono text-xs text-[color:var(--accent)]">01</span>
                <p className="text-base leading-7 text-[color:var(--text-secondary)]"><strong className="font-semibold text-[color:var(--text-primary)]">The one-day lab.</strong> Your first day working next to AI, step by step.</p>
              </li>
              <li className="grid gap-2 py-6 sm:grid-cols-[2.5rem_1fr] sm:gap-5">
                <span className="font-mono text-xs text-[color:var(--accent)]">02</span>
                <p className="text-base leading-7 text-[color:var(--text-secondary)]"><strong className="font-semibold text-[color:var(--text-primary)]">The Art of the Prompt.</strong> How to tell your other brain what you want, so it gives you something you can use.</p>
              </li>
              <li className="grid gap-2 py-6 last:pb-0 sm:grid-cols-[2.5rem_1fr] sm:gap-5">
                <span className="font-mono text-xs text-[color:var(--accent)]">03</span>
                <p className="text-base leading-7 text-[color:var(--text-secondary)]"><strong className="font-semibold text-[color:var(--text-primary)]">Every worksheet from the book, ready to print.</strong> The Ten Day Proof log, the Nightly Page, the Daily Sprint Log, the Weekly Scorecard with the three to four week check, and the Sprint Plan.</p>
              </li>
            </ul>
          </div>
        </section>

        <section className="border-y border-[color:var(--border-light)] bg-[var(--section-tint)] px-5 py-16 sm:px-8 sm:py-24" aria-labelledby="book-form-heading">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.85fr_1fr] lg:items-start lg:gap-24">
            <div className="max-w-md">
              <h2 id="book-form-heading" className="mt-4 font-display text-3xl font-medium tracking-[-0.04em] sm:text-4xl">Where should I send it?</h2>
            </div>

            <div className="rounded-[1.35rem] border border-[color:var(--border-light)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)] sm:p-9">
              {submitted ? (
                <div data-testid="book-thank-you" role="status" aria-live="polite">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-dim)] text-[color:var(--accent)]" aria-hidden="true">
                    <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none">
                      <path d="m4.5 10.2 3.4 3.4 7.6-7.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <h3 className="mt-5 font-display text-2xl font-medium tracking-[-0.03em]">It&apos;s yours.</h3>
                  <p className="mt-3 max-w-md text-sm leading-6 text-[color:var(--text-secondary)]">Print the Ten Day Proof log first. Tomorrow at 8, set a timer and start the one piece of work only you can do.</p>
                  <a
                    href="/downloads/your-first-day-with-your-other-brain.pdf"
                    className="mt-7 inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[color:var(--action-text)] shadow-[var(--shadow-cta)] transition hover:bg-[var(--accent-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
                    data-testid="book-download"
                  >
                    Download the guide (PDF)
                  </a>
                </div>
              ) : (
                <form onSubmit={handleSubmit} data-testid="book-form">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="block text-sm font-medium text-[color:var(--text-primary)]">
                      First name
                      <input
                        type="text"
                        name="firstName"
                        autoComplete="given-name"
                        maxLength={100}
                        required
                        value={firstName}
                        onChange={(event) => setFirstName(event.target.value)}
                        className="mt-2 min-h-12 w-full rounded-xl border border-[color:var(--border-light)] bg-[var(--bg-primary)] px-4 text-base text-[color:var(--text-primary)] outline-none transition placeholder:text-[color:var(--text-secondary)] focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[var(--accent-dim)]"
                        data-testid="book-first-name"
                      />
                    </label>
                    <label className="block text-sm font-medium text-[color:var(--text-primary)]">
                      Email
                      <input
                        type="email"
                        name="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        className="mt-2 min-h-12 w-full rounded-xl border border-[color:var(--border-light)] bg-[var(--bg-primary)] px-4 text-base text-[color:var(--text-primary)] outline-none transition placeholder:text-[color:var(--text-secondary)] focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[var(--accent-dim)]"
                        data-testid="book-email"
                      />
                    </label>
                  </div>
                  {error && (
                    <p className="mt-4 rounded-lg border border-[color:var(--accent)]/35 bg-[var(--accent-dim)] px-4 py-3 text-sm leading-6 text-[color:var(--text-primary)]" role="alert" aria-live="assertive" data-testid="book-error">
                      {error}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={pending}
                    className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[color:var(--action-text)] shadow-[var(--shadow-cta)] transition hover:bg-[var(--accent-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] disabled:cursor-wait disabled:opacity-70 sm:w-auto"
                    data-testid="book-submit"
                  >
                    {pending ? "Sending..." : "Send me the guide"}
                  </button>
                  <p className="mt-4 max-w-md text-xs leading-5 text-[color:var(--text-secondary)]">One email with the guide. After that, an occasional note from me. Unsubscribe any time.</p>
                </form>
              )}
            </div>
          </div>
        </section>

        <section className="px-5 py-16 sm:px-8 sm:py-24" aria-labelledby="book-tools-heading">
          <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[0.72fr_1.28fr] lg:gap-24">
            <div>
              <h2 id="book-tools-heading" className="mt-4 font-display text-3xl font-medium tracking-[-0.04em] sm:text-4xl">The tools I&apos;m using right now</h2>
            </div>
            <div className="border-l-2 border-[var(--accent)] pl-6 sm:pl-8">
              <p className="max-w-2xl text-base leading-7 text-[color:var(--text-secondary)]">The tools change faster than any book can. This is where I keep my current picks, so the book never goes out of date on you.</p>
              <div className="mt-7 rounded-xl border border-dashed border-[color:var(--border-light)] bg-[var(--surface)] p-5 sm:p-6">
                <p className="text-sm font-medium text-[color:var(--text-primary)]">Pete: add your current tool picks here</p>
                <p className="mt-2 font-mono text-xs text-[color:var(--text-secondary)]">Updated: <time dateTime="2026-10-25">October 25, 2026</time></p>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-[var(--bg-dark)] px-5 py-14 text-[color:var(--surface)] sm:px-8 sm:py-20" aria-labelledby="book-company-heading">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <h2 id="book-company-heading" className="mt-4 font-display text-3xl font-medium tracking-[-0.04em] sm:text-4xl">Want company?</h2>
              <p className="mt-4 text-base leading-7 text-[#c4d1d2]">A kitchen timer and a notebook run the whole method. If you want to run it alongside other owners, UpSprint is where we sprint together.</p>
            </div>
            <div className="flex w-full flex-col items-start gap-4 sm:w-auto sm:shrink-0">
              <a href="/" className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[color:var(--action-text)] transition hover:bg-[var(--brand-coral)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e8a29c]" data-testid="book-upsprint-link">Try UpSprint free</a>
              <a href="https://ultradianpartners.com" target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-[#d8e0df] underline decoration-white/30 underline-offset-4 transition hover:text-white hover:decoration-white" data-testid="book-coaching-link">Work with me one on one at ultradianpartners.com</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[color:var(--border-light)] px-5 py-7 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[color:var(--text-secondary)]">Pete Moulton. 29 years helping owners grow.</p>
        </div>
      </footer>
    </div>
  );
}

export default BookDownloadPage;
