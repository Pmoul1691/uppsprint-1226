import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Check } from "lucide-react";
import ProductDemoLoop from "./ultradia/ProductDemoLoop";
import LiveTimerMockup from "./ultradia/LiveTimerMockup";
import UltradiaNav from "./ultradia/UltradiaNav";
import UltradiaFooter from "./ultradia/UltradiaFooter";
import PricingPage from "./ultradia/PricingPage";
import FocusQuizPopup from "./ultradia/FocusQuizPopup";
import analytics from "@/utils/analytics";
import { SIGNED_OUT_HOME_HERO } from "./shared/sharedEntryContent";

const API_URL = process.env.REACT_APP_BACKEND_URL;

const EYEBROW = "text-xs font-semibold tracking-[0.02em] text-[var(--ink-2)]";
const H2_BASE = "font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[var(--ink)]";
const H2 = H2_BASE;
const TONE = "text-[var(--ink-3)]";
const SECTION = "mx-auto max-w-[1240px] px-6";
const BTN = "inline-flex min-h-11 items-center justify-center rounded-full text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]";
const BTN_RED = `${BTN} bg-[var(--app-action)] px-7 py-3 text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)]`;
const BTN_INK = `${BTN} border border-[var(--line-strong)] bg-[var(--surface)] px-[26px] py-3 text-[var(--ink)] hover:border-[var(--ink)]`;
const BTN_OUTLINE = `${BTN} border border-[var(--line-strong)] bg-[var(--surface)] px-[26px] py-3 text-[var(--ink)] hover:border-[var(--ink)]`;

const CheckIcon = () => <Check size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 flex-none text-[var(--ink-2)]" />;

const LiveDot = () => <span className="h-2 w-2 rounded-full bg-[var(--ink-2)]" aria-hidden="true" />;

const LandingPage = ({ onGetStarted, user, oneDay = false, oneDayAccessContent }) => {
  const navigate = useNavigate();
  const [, setStats] = useState(null);
  const [, setMenuOpen] = useState(false);
  const oneDayMember = user?.oneday_cohort_member === true;
  const heroCopy = !user ? SIGNED_OUT_HOME_HERO : null;

  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView();
    let active = true;
    fetch(`${API_URL}/api/stats/public`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => active && data && setStats(data))
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const startFree = (section = "hero") => {
    if (oneDay) {
      if (oneDayMember) return navigate("/oneday");
      if (onGetStarted) return onGetStarted();
      return navigate(`/auth?mode=signup&redirect=${encodeURIComponent("/oneday")}`);
    }
    analytics.homepageCta({ section, plan: "free" });
    if (!user) {
      analytics.signupStarted({ source: "homepage_cta", plan: "free", homepage_section: section });
      if (onGetStarted) return onGetStarted();
      return navigate("/auth?mode=signup");
    }
    return navigate("/app");
  };

  const primaryLabel = oneDay && oneDayMember
    ? "Open my OneDay space"
    : user && oneDay ? "Use my invitation"
    : oneDay ? "Create free account"
    : user ? "Open the app" : "Start your 7-day trial";
  const finalLabel = oneDay && oneDayMember
    ? "Open my OneDay space"
    : user && oneDay ? "Join OneDay free"
    : oneDay ? "Create free account"
    : user ? "Open the app" : "Start your 7-day trial";

  const steps = [
    ["01", "Start a Sprint", "Set aside up to 75 minutes for the work that matters."],
    ["02", "Choose a Commitment", "Objectives are goals. Commitments are the concrete actions that move them forward."],
    ["03", "Execute", oneDay ? "Work on your own, or join a Room to focus alongside others." : "Work on your own, or join a live Room and focus alongside others."],
    ["04", "Record and repeat", "Mark it done only when it's finished. Recover for 15 minutes, then go again."],
  ];

  const problems = [
    ["01", "Excitement fades", "The new program starts strong. By week three, participation is a handful of the usual people."],
    ["02", "Leaders end up chasing", "Instead of leading, you spend the week reminding people to show up and do what they said."],
    ["03", "Check-ins replace the work", "Another meeting about the work isn't the work. The calls still don't get made."],
  ];

  const leaderPoints = [
    ["Everyone's Commitments, in the open.", "See what each person chose to finish today."],
    ["Commitments close in real time.", "No status meeting needed to know what got done."],
    ["Weekly results.", "Completed Commitments, Sprints, logged focus and check-ins."],
    ["Fits your day.", "Google Calendar and Google Tasks built in."],
  ];

  const avatars = [["JM", "#3B8C8A"], ["RA", "#8B3FD9"], ["SP", "#B26F00"], ["Y", "#13804D"]];

  return (
    <div
      className="theme-warm public-page landing-page min-h-[100dvh] overflow-x-hidden bg-[var(--canvas)] font-body text-[var(--ink)]"
      data-testid="landing-page"
    >
      <UltradiaNav
        user={user}
        variant={oneDay ? "oneday" : "default"}
        onMenuChange={oneDay ? setMenuOpen : undefined}
        onSignIn={() => navigate(oneDay ? `/auth?mode=login&redirect=${encodeURIComponent("/oneday")}` : "/auth?mode=login")}
        onStartFree={() => startFree("nav")}
      />
      <main>
        {/* HERO */}
        <section className={`${SECTION} flex flex-col gap-14 pb-16 pt-14 sm:pt-20 lg:flex-row lg:items-center lg:pb-[72px] lg:pt-[88px]`} data-testid="landing-hero">
          <div className="min-w-0 lg:flex-[1_1_520px]">
            <p className={`${EYEBROW} mb-[22px]`} data-testid={oneDay ? "oneday-hero-eyebrow" : "hero-eyebrow"}>Growth. Delivered. Daily.</p>
            <h1 className={`font-heading font-semibold tracking-[-0.02em] ${heroCopy ? 'text-[24px] leading-[30px] sm:text-[26px] sm:leading-[32px]' : 'text-[28px] leading-[34px] sm:text-[40px] sm:leading-[44px]'}`} data-testid={oneDay ? "oneday-hero-headline" : "hero-headline"}>
              {heroCopy ? heroCopy.headline : <><span className="mb-2.5 block text-sm leading-5 font-medium tracking-[-0.01em] text-[#6B6B7B]">UpSprint includes:</span>{" "}
              <span className={TONE}>Virtual Coworking, Collaborative Accountability,</span>{" "}
              <span>Transparent Execution &amp; Results Tracking</span></>}
            </h1>
            <p className="mt-6 max-w-[560px] text-base leading-6 text-[#4A4A5A]">{heroCopy ? heroCopy.description : 'Give your team a shared place to turn Objectives into Commitments, work alongside others, and see their progress.'}</p>
            <div className="mt-[34px] flex flex-wrap gap-3">
              <button type="button" onClick={() => startFree("hero")} className={BTN_RED} data-testid={oneDay ? "oneday-hero-cta" : "hero-start-free-btn"}>
                {primaryLabel}
              </button>
              {oneDay && !user && (
                <button type="button" onClick={() => navigate(`/auth?mode=login&redirect=${encodeURIComponent("/oneday")}`)} className={BTN_OUTLINE} data-testid="button-sign-in-hero">Sign in</button>
              )}
              {!oneDay && <a href="#team-pricing" className={BTN_OUTLINE} data-testid="hero-team-plans">See team plans</a>}
            </div>
            {oneDay ? (
              <p className="mt-3.5 max-w-lg text-sm leading-6 text-[#6B6B7B]" data-testid="oneday-free-note">
                Free for OneDay founders. Sign in with Google or email and start working together. No access code needed.
              </p>
            ) : (
              <p className="mt-3.5 text-sm text-[#6B6B7B]" data-testid="hero-pricing-note">
                No card required. $29 a month after your trial.{" "}
                <a href="#pricing" className="font-semibold text-[#0B0B12] underline decoration-[#C9C9D3] underline-offset-4 hover:decoration-current" data-testid="hero-compare-pricing">See pricing</a>
              </p>
            )}
            <div className="mt-9 flex max-w-[560px] items-center gap-3.5 border-t border-[#ECECF1] pt-7" data-testid="hero-founder">
              <img src="/pete-moulton.jpeg" alt="Pete Moulton" width="48" height="48" className="h-12 w-12 flex-none rounded-full object-cover" />
              <p className="text-sm leading-5 text-[#4A4A5A]"><strong className="font-semibold text-[#0B0B12]">Built by Pete Moulton,</strong> who has coached more than 1,800 agents and business owners since 2006.</p>
            </div>
          </div>
          <div className="relative min-w-0 lg:flex-[1_1_420px]">
            <span className="absolute left-1/2 top-[-14px] z-10 inline-flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-[7px] text-xs font-medium tracking-[0.02em] text-[var(--ink-2)]">
              <LiveDot />Live Sprint Room
            </span>
            <div className="mx-auto max-w-[540px]">
              <ProductDemoLoop />
            </div>
          </div>
        </section>

        {/* PROOF BAND */}
        <section aria-label="Why it matters" className="border-y border-[#ECECF1] bg-[#FAFAFC]" data-testid="landing-proof">
          <div className={`${SECTION} grid sm:grid-cols-2 lg:grid-cols-4`}>
            <div className="border-b border-[#ECECF1] py-8 sm:pr-7 lg:border-b-0 lg:py-10">
              <p className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">47<span className="text-sm text-[var(--ink-3)]"> sec</span></p>
              <p className="mt-2 text-sm leading-5 text-[#4A4A5A]">How long people now stay on one screen before switching.</p>
              <p className="mt-2 text-xs text-[#6B6B7B]">Gloria Mark, UC Irvine</p>
            </div>
            <div className="border-b border-[#ECECF1] py-8 sm:pl-7 lg:border-b-0 lg:px-7 lg:py-10">
              <p className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">75<span className="text-[var(--ink-3)]">/</span>15</p>
              <p className="mt-2 text-sm leading-5 text-[#4A4A5A]">Minutes of focus, then recovery. Most people stop after four cycles.</p>
              <p className="mt-2 text-xs text-[#6B6B7B]">The Ultradian Method©</p>
            </div>
            <div className="border-b border-[#ECECF1] py-8 sm:border-b-0 sm:pr-7 lg:px-7 lg:py-10" data-testid="landing-live-stats">
              <p className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">138</p>
              <p className="mt-2 text-sm leading-5 text-[#4A4A5A]">Experiments, nearly 20,000 people: tracking progress works better when someone else can see it.</p>
              <p className="mt-2 text-xs"><Link to="/science" className="text-[#4A4A5A] underline underline-offset-2 hover:text-[#0B0B12]">Read the research</Link></p>
            </div>
            <div className="py-8 sm:pl-7 lg:py-10">
              <p className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">1,800<span className="text-[var(--ink)]">+</span></p>
              <p className="mt-2 text-sm leading-5 text-[#4A4A5A]">Agents and business owners coached by our founder since 2006.</p>
              <p className="mt-2 text-xs text-[#6B6B7B]">28 years of watching people work</p>
            </div>
          </div>
        </section>

        {/* PROBLEM */}
        <section className={`${SECTION} pb-8 pt-24 lg:pt-32`} aria-labelledby="homepage-problem-heading" data-testid="landing-why-last-stopped">
          <p className={`${EYEBROW} mb-[18px]`}>Why the last initiative stopped</p>
          <h2 id="homepage-problem-heading" className={`${H2} max-w-[900px]`}><span className={TONE}>Kickoffs are easy.</span> Showing up on day 30 is the hard part.</h2>
          <div className="mt-14 grid gap-5 md:grid-cols-3">
            {problems.map(([number, title, copy]) => (
              <article key={number} className="rounded-[20px] border border-[#ECECF1] p-7">
              <p className="font-heading text-sm font-semibold text-[#6B6B7B]">{number}</p>
                <h3 className="mb-2 mt-3.5 text-xl font-semibold tracking-[-0.01em]">{title}</h3>
                <p className="text-base leading-6 text-[#4A4A5A]">{copy}</p>
              </article>
            ))}
          </div>
          <p className="mt-10 max-w-[760px] text-base font-medium leading-6">UpSprint gives your team a place to return to every day, where the shared practice is <span className="font-semibold">doing the work</span>, not talking about it.</p>
        </section>

        {/* DAILY LOOP */}
        <section id="product-overview" className={`${SECTION} flex scroll-mt-20 flex-col gap-16 pb-8 pt-24 lg:flex-row lg:items-center lg:pt-32`} data-testid="landing-positioning">
          <div className="min-w-0 lg:flex-[1_1_460px]">
            <p className={`${EYEBROW} mb-[18px]`}>The daily loop</p>
            <h2 className={H2_BASE}><span className={TONE}>One day in UpSprint.</span> Four steps, repeated.</h2>
            <ol className="mt-11 flex flex-col">
              {steps.map(([number, title, copy], index) => (
                <li key={number} className={`flex gap-5 border-t border-[#ECECF1] py-5 ${index === steps.length - 1 ? "border-b" : ""}`}>
                  <span className="min-w-[28px] font-heading text-sm font-semibold text-[var(--ink-2)]" aria-hidden="true">{number}</span>
                  <div>
                    <h3 className="text-xl font-semibold leading-7">{title}</h3>
                    <p className="mt-1 text-base leading-6 text-[#4A4A5A]">{copy}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <figure className="mx-auto w-full min-w-0 max-w-[460px] lg:flex-[1_1_420px]">
            <LiveTimerMockup />
          </figure>
        </section>

        {/* THREE IDEAS */}
        <section id="ideas" className={`${SECTION} pb-8 pt-24 lg:pt-32`} data-testid="landing-outcomes">
          <p className={`${EYEBROW} mb-[18px]`}>The three ideas</p>
          <h2 className={`${H2} max-w-[820px]`}><span className={TONE}>Simple ideas.</span> Hard to do alone.</h2>
          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <article className="flex flex-col overflow-hidden rounded-3xl border border-[#ECECF1]">
              <div className="flex flex-col gap-2.5 border-b border-[#ECECF1] bg-[#FAFAFC] p-7" aria-hidden="true">
                <span className="flex items-center gap-2.5 rounded-xl border border-[#ECECF1] bg-white px-3.5 py-3 text-sm"><span className="h-4 w-4 flex-none rounded-[5px] bg-[#0B0B12]" /><span className="text-[#6B6B7B] line-through">Send 3 listing presentations</span></span>
                <span className="flex items-center gap-2.5 rounded-xl border border-[var(--line-strong)] bg-white px-3.5 py-3 text-sm font-semibold"><span className="h-4 w-4 flex-none rounded-[5px] border border-[var(--line-strong)]" />Call back 5 expired listings</span>
                <span className="flex items-center gap-2.5 rounded-xl border border-[#ECECF1] bg-white px-3.5 py-3 text-sm"><span className="h-4 w-4 flex-none rounded-[5px] border-[1.5px] border-[#C9C9D3]" />Follow up with Tuesday's open house</span>
              </div>
              <div className="p-7">
                <h3 className="mb-2 text-xl font-semibold leading-7">Focused work</h3>
                <p className="text-base leading-6 text-[#4A4A5A]">One Commitment, one Sprint. Protect time for prospecting, client follow-up or whatever moves the business.</p>
              </div>
            </article>
            <article className="flex flex-col overflow-hidden rounded-3xl border border-[#ECECF1]">
              <div className="flex min-h-[164px] flex-wrap items-center justify-center gap-4 border-b border-[#ECECF1] bg-[#FAFAFC] p-7" aria-hidden="true">
                <span className="flex">
                  {avatars.map(([initials, color], index) => (
                    <span key={initials} className={`grid h-14 w-14 place-items-center rounded-full border-[3px] border-[#FAFAFC] font-semibold text-white ${index ? "-ml-3" : ""}`} style={{ background: color }}>{initials}</span>
                  ))}
                </span>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#ECECF1] bg-white px-3.5 py-2 text-sm font-semibold"><LiveDot />4 in sprint</span>
              </div>
              <div className="p-7">
                <h3 className="mb-2 text-xl font-semibold leading-7">Collaborative accountability</h3>
                <p className="text-base leading-6 text-[#4A4A5A]">{oneDay
                  ? "Work alongside other people, each focused on their own Commitment. OneDay cohort members can use shared Rooms."
                  : "Work alongside other people, each on their own Commitment. Nobody wants to be the one camera that isn't working."}</p>
              </div>
            </article>
            <article className="flex flex-col overflow-hidden rounded-3xl border border-[#ECECF1] md:col-span-2 lg:col-span-1">
              <div className="flex flex-col gap-3.5 border-b border-[#ECECF1] bg-[#FAFAFC] p-7" aria-hidden="true">
                {[["Sprints this week", "12", "80%", "var(--ink)"], ["Commitments finished", "9", "60%", "var(--ink-2)"], ["Focus logged", "11.5 h", "70%", "var(--recovery)"]].map(([label, value, width, color]) => (
                  <React.Fragment key={label}>
                    <span className="flex justify-between text-sm font-semibold"><span>{label}</span><span>{value}</span></span>
                    <span className="block h-2 overflow-hidden rounded-lg bg-[#ECECF1]"><span className="block h-2" style={{ width, background: color }} /></span>
                  </React.Fragment>
                ))}
              </div>
              <div className="p-7">
                <h3 className="mb-2 text-xl font-semibold leading-7">Transparent execution</h3>
                <p className="text-base leading-6 text-[#4A4A5A]">Record focused work and track progress. Saving a Sprint and finishing a Commitment are two different things.</p>
              </div>
            </article>
          </div>
        </section>

        {/* FOR TEAM LEADERS */}
        <section id="leaders" className={`${SECTION} flex scroll-mt-20 flex-col gap-14 pb-8 pt-24 lg:flex-row lg:items-center lg:pt-32`} data-testid="landing-leaders">
          <div className="min-w-0 lg:flex-[1_1_380px]">
            <p className={`${EYEBROW} mb-[18px]`}>For team leaders</p>
            <h2 className={H2_BASE}><span className={TONE}>Stop chasing.</span> Start seeing the work.</h2>
            <ul className="mt-9 flex flex-col gap-[18px]">
              {leaderPoints.map(([title, copy]) => (
                <li key={title} className="flex gap-3.5 text-base leading-6"><CheckIcon /><span><strong className="font-semibold">{title}</strong> <span className="text-[#4A4A5A]">{copy}</span></span></li>
              ))}
            </ul>
            {!oneDay && <a href="#team-pricing" className={`${BTN_INK} mt-9`} data-testid="leaders-team-plans">See team plans</a>}
          </div>
          <div className="min-w-0 lg:flex-[1.3_1_520px]">
            <div className="rounded-3xl border border-[#E4E4EB] bg-[#FAFAFC] p-3 shadow-[0_40px_90px_-50px_rgba(11,11,18,0.3)]">
              <div className="overflow-hidden rounded-2xl border border-[#ECECF1] bg-white">
                <div className="flex gap-1.5 border-b border-[#ECECF1] px-3.5 py-[11px]" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#E4E4EB]" /><span className="h-2.5 w-2.5 rounded-full bg-[#E4E4EB]" /><span className="h-2.5 w-2.5 rounded-full bg-[#E4E4EB]" />
                </div>
                <img src="/landing/ultradia-results-dashboard.png" alt="UpSprint weekly results: an accountability score, a sprint history chart and a coach's note" loading="lazy" className="block w-full" />
              </div>
            </div>
          </div>
        </section>

        {/* THE ULTRADIAN METHOD */}
        <section id="method" className={`${SECTION} scroll-mt-20 pb-8 pt-24 lg:pt-32`} data-testid="landing-method">
          <p className={`${EYEBROW} mb-[18px]`}>The Ultradian Method©</p>
          <h2 className={`${H2} max-w-[900px]`}><span className={TONE}>Your brain can't focus hard for eight straight hours.</span> So stop asking it to.</h2>
          <p className="mt-[22px] max-w-[680px] text-base leading-6 text-[#4A4A5A]">Manage your energy, not just your time. Do your hardest work in one focused block at the hour you're sharpest, then stop and recover. The clock serves the energy, not the other way round.</p>

          <div className="mt-14 flex flex-col gap-9 rounded-[28px] border border-[#E4E4EB] p-6 sm:p-10">
            <div className="grid gap-7 sm:grid-cols-3">
              {[
                ["75", "Minutes focus", "Up to 75 minutes on one Commitment. Mics muted, notifications off."],
                ["15", "Minutes recovery", "A real break, so the next sprint is as sharp as the first."],
                ["4", "Cycles", "Most people stop after four. That's a full, productive day."],
              ].map(([value, label, copy]) => (
                <div key={label}>
                  <p className="font-heading text-[40px] font-semibold leading-[44px] tracking-[-0.02em] text-[var(--ink)]">{value}</p>
                  <p className="mt-2.5 text-sm font-semibold">{label}</p>
                  <p className="mt-1.5 text-sm leading-5 text-[#4A4A5A]">{copy}</p>
                </div>
              ))}
            </div>

            <div role="img" aria-label="A day of four 90-minute cycles, each 75 minutes of focus followed by 15 minutes of recovery">
              <div className="grid grid-cols-4 gap-2.5">
                {[1, 2, 3, 4].map((cycle) => (
                  <div key={cycle} className="flex flex-col gap-2">
                    <span className="flex h-3.5 overflow-hidden rounded-[7px]"><span className="bg-[var(--ink)]" style={{ flex: 75 }} /><span className="bg-[var(--recovery)]" style={{ flex: 15 }} /></span>
                    <span className="text-xs font-semibold text-[#6B6B7B]">Cycle {cycle}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-5 border-t border-[#ECECF1] pt-7">
              <p className="min-w-0 flex-[1_1_420px] text-base leading-6 text-[#4A4A5A]"><span className="font-semibold text-[#0B0B12]">Work at your best hour.</span> Some people prospect at 7 AM, some at 4 PM. The method fits your energy, not a fixed schedule.</p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Link to="/science" className={`${BTN} border border-[var(--line-strong)] px-5 py-[11px] text-sm text-[var(--ink)] hover:border-[var(--ink)]`} data-testid="landing-method-science-link">Read the research</Link>
                <FocusQuizPopup
                  user={user}
                  variant={oneDay ? "oneday" : undefined}
                  manualOnly
                  actionLabel={oneDay ? (oneDayMember ? "Continue to OneDay" : user ? "Join OneDay free" : "Create account") : undefined}
                  onStartFree={() => startFree("method")}
                  triggerClassName={`${BTN} border border-[var(--line-strong)] bg-transparent px-5 py-3 text-sm text-[var(--ink)] hover:border-[var(--ink)]`}
                />
              </div>
            </div>
          </div>
        </section>

        {/* PRICING */}
        {!oneDay && (
          <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-16" data-testid="landing-pricing">
            <PricingPage user={user} embedded onStartFree={() => startFree("pricing")} />
          </section>
        )}

        {/* FINAL CTA */}
        <section className={`${SECTION} py-24 lg:py-32`} data-testid="landing-final-cta">
          <div className="flex flex-wrap items-center justify-between gap-8 rounded-[32px] border border-[var(--line)] bg-[var(--surface)] px-7 py-14 text-[var(--ink)] sm:px-14 sm:py-[72px]">
            <div className="min-w-0 flex-[1_1_480px]">
              <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]"><span className="text-[var(--ink-3)]">Start on purpose.</span> Stop on purpose.</h2>
              <p className="mt-4 text-sm text-[var(--ink-2)]">{oneDay ? "UpSprint for OneDay. Free for OneDay founders." : "UpSprint. Growth. Delivered. Daily."}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => startFree("final")} className={`${BTN} border border-[var(--line-strong)] bg-[var(--surface)] px-7 py-3 text-[var(--ink)] hover:border-[var(--ink)] focus-visible:outline-[var(--app-action)]`} data-testid={oneDay ? "oneday-final-cta" : "final-start-free-btn"}>{finalLabel}</button>
              <Link to="/rooms" className={`${BTN} border border-[var(--line-strong)] bg-[var(--surface)] px-[26px] py-[14px] text-[var(--ink-2)] hover:border-[var(--ink)] hover:text-[var(--ink)] focus-visible:outline-[var(--app-action)]`} data-testid="final-watch-room">Watch a live room</Link>
            </div>
          </div>
        </section>
        {oneDay && oneDayAccessContent}
      </main>
      <UltradiaFooter variant={oneDay ? "oneday" : "default"} onStartFree={() => startFree("footer")} />
    </div>
  );
};

export default LandingPage;
