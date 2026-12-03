import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle } from "lucide-react";
import MetaDescription from "./MetaDescription";
import WatchSprintPeek from "./ultradia/WatchSprintPeek";
import JsonLd from "./JsonLd";
import analytics from "../utils/analytics";
import { SEO_PAGES } from "../data/seoPages";
import UltradiaNav from "./ultradia/UltradiaNav";
import UltradiaFooter from "./ultradia/UltradiaFooter";
import { BrandText } from "./Logo";
import AeoSeoPage from "./AeoSeoPage";

export default function SeoLandingPage({ slug }) {
  const navigate = useNavigate();
  const [peekOpen, setPeekOpen] = useState(false);
  const page = SEO_PAGES[slug];
  if (!page) return null;

  const startFree = () => {
    analytics.signupStarted({ source: slug, plan: "free" });
    navigate("/auth?mode=signup");
  };

  const watchSprint = () => {
    analytics.sprintDemoViewed({ source: slug });
    setPeekOpen(true);
  };

  if (page.aeo) return <AeoSeoPage page={page} onStartFree={startFree} />;

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <MetaDescription
        title={page.metaTitle}
        description={page.metaDescription}
        url={page.route}
        noSuffix
      />
      {page.faqs && page.faqs.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: page.faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }}
        />
      )}

      <UltradiaNav
        onSignIn={() => navigate("/auth?mode=login")}
        onStartFree={startFree}
      />

      <section className="pt-16 pb-16 md:pt-24 md:pb-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <h1 className="text-3xl md:text-[2.75rem] font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
            <BrandText>{page.h1}</BrandText>
          </h1>
          {page.byline && (
            <p className="text-sm text-[color:var(--text-light)] mb-6">
              By <Link to="/about" className="text-[color:var(--app-action)] hover:underline">Pete Moulton</Link>, founder of <BrandText>UpSprint.io</BrandText>. Teaching the Ultradian Method© since 2006.
            </p>
          )}
          <p className="text-lg text-[color:var(--text-secondary)] max-w-2xl mx-auto mb-8 leading-relaxed">
            <BrandText>{page.subhead}</BrandText>
          </p>
          {page.answer && (
            <div className="max-w-2xl mx-auto mb-8 text-left rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-5 md:p-6">
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--status-warning)] font-medium mb-2">In short</p>
              <p className="text-base text-[color:var(--text-primary)] leading-relaxed"><BrandText>{page.answer}</BrandText></p>
              {page.source && (
                <p className="text-sm text-[color:var(--text-light)] leading-relaxed mt-3">
                  <BrandText>{page.source.claim}</BrandText>{" "}
                  <a href={page.source.href} target="_blank" rel="noopener noreferrer nofollow" className="text-[color:var(--app-action)] hover:underline"><BrandText>{page.source.attribution}</BrandText></a>
                </p>
              )}
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <button
              onClick={startFree}
              className="bg-[var(--accent)] text-[color:var(--action-text)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all min-w-[140px]"
            >
              Start free
            </button>
            <button
              onClick={watchSprint}
              className="text-[color:var(--app-action)] hover:text-[color:var(--app-action-hover)] border border-[var(--app-action)] hover:border-[var(--app-action)] rounded-full px-8 py-3.5 text-base font-medium transition-all"
            >
              Watch a sprint, no sign-up needed
            </button>
          </div>
          <p className="text-xs text-[color:var(--text-light)] mt-4">7 days free. No card required. Subscribe to continue.</p>
        </div>
      </section>

      <section className="py-16 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          {page.bulletsHeading && (
            <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-10 tracking-tight">
              <BrandText>{page.bulletsHeading}</BrandText>
            </h2>
          )}
          <ul className="space-y-7">
            {page.bullets.map((b, i) => (
              <li key={i} className="flex gap-4 items-start">
                <CheckCircle
                  size={20}
                  className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]"
                  strokeWidth={2}
                />
                <p className="text-base text-[color:var(--text-primary)] leading-relaxed">
                  <strong className="font-semibold"><BrandText>{b.heading}</BrandText></strong>{" "}
                  <BrandText>{b.body}</BrandText>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {(page.whoFor || page.closing) && (
        <section className="py-16 md:py-16 px-6 md:px-12">
          <div className="max-w-3xl mx-auto space-y-5">
            {page.whoFor && (
              <p className="text-base text-[color:var(--text-secondary)] leading-relaxed">
                <strong className="text-[color:var(--text-primary)] font-medium">Who it is for:</strong>{" "}
                <BrandText>{page.whoFor}</BrandText>
              </p>
            )}
            {page.closing && (
              <p className="text-base text-[color:var(--text-secondary)] leading-relaxed border-l-2 border-[var(--border-light)] pl-5 italic">
                <BrandText>{page.closing}</BrandText>
              </p>
            )}
          </div>
        </section>
      )}

      <section className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-xl mx-auto text-center">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">
            Ready to do the work?
          </h2>
          <p className="text-[color:var(--text-secondary)] mb-8 text-base">
            Try Commitments, Sprints, and coworking Rooms free for 7 days. No card required. Subscribe to continue after your trial.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <button
              onClick={startFree}
              className="bg-[var(--accent)] text-[color:var(--action-text)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all min-w-[140px]"
            >
              Start free
            </button>
            <button
              onClick={watchSprint}
              className="text-[color:var(--app-action)] hover:text-[color:var(--app-action-hover)] border border-[var(--app-action)] hover:border-[var(--app-action)] rounded-full px-8 py-3.5 text-base font-medium transition-all"
            >
              Watch a sprint, no sign-up needed
            </button>
          </div>
          <p className="text-xs text-[color:var(--text-light)] mt-4">7 days free. No card required. Subscribe to continue.</p>
        </div>
      </section>

      {page.faqs && page.faqs.length > 0 && (
        <section className="py-12 md:py-14 px-6 md:px-12">
          <div className="max-w-3xl mx-auto">
            <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight">
              Common questions
            </h2>
            <div className="space-y-3">
              {page.faqs.map((f, i) => (
                <details
                  key={i}
                  className="group rounded-xl border border-[var(--border-light)] bg-white p-5 [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-4 text-base font-medium text-[color:var(--text-primary)]">
                    <BrandText>{f.q}</BrandText>
                    <span className="text-[color:var(--text-secondary)] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                  </summary>
                  <p className="mt-3 text-base text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{f.a}</BrandText></p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {page.related && page.related.length > 0 && (
        <section className="px-6 md:px-12 pb-10">
          <div className="max-w-4xl mx-auto">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--text-secondary)] mb-4 text-center">Keep reading</p>
            <div className="flex flex-wrap justify-center gap-3">
              {page.related.map((r) => (
                <Link key={r.to} to={r.to} className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">
                  <BrandText>{r.label}</BrandText>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <UltradiaFooter />

      {peekOpen && (
        <WatchSprintPeek
          open={peekOpen}
          onClose={() => setPeekOpen(false)}
          onJoin={(roomKey) => {
            setPeekOpen(false);
            if (roomKey) {
              navigate(`/coworking?room=${encodeURIComponent(roomKey)}`);
              return;
            }
            startFree();
          }}
        />
      )}
    </div>
  );
}
