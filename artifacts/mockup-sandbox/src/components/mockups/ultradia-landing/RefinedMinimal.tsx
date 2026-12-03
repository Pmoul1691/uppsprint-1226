import React, { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

import goldEmblem from "./assets/gold-emblem.svg";
import RoomMidSprint from "./_RoomMidSprint";

const PRICING_TIERS = [
  {
    tier: "Tier One",
    name: "Individual",
    audience: "1 person",
    monthly: "$29",
    annual: "$265",
    description: "A full Ultradia rhythm for one person who is ready to make daily execution more reliable.",
  },
  {
    tier: "Tier Two",
    name: "Group Tier",
    audience: "4–9 users",
    monthly: "$25",
    annual: "$225",
    description: "A shared cadence for small groups who want to begin, focus, and follow through together.",
  },
  {
    tier: "Tier Three",
    name: "Team Tier",
    audience: "9–35 users",
    monthly: "$20",
    annual: "$175",
    description: "A consistent operating rhythm for growing teams, across both the 9–19 and 20–35 seat ranges.",
  },
  {
    tier: "Tier Four",
    name: "Organizational Tier",
    audience: "36–50 users",
    monthly: "$15",
    annual: "$125",
    description: "A team-wide way to make focused execution and visible progress part of the culture.",
  },
  {
    tier: "Tier Five",
    name: "Enterprise",
    audience: "50+ users",
    monthly: "Custom",
    annual: null,
    description: "A tailored Ultradia rollout for larger organizations with their own operating needs.",
  },
  {
    tier: "Tier Six",
    name: "Educational Tier",
    audience: "Eligible educators & students",
    monthly: "$10",
    annual: "$95",
    description: "The complete Ultradia experience at an accessible rate for teachers and students.",
  },
];

export default function RefinedMinimal() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#121211] selection:bg-[#EAE4D3] overflow-hidden relative">
      <style dangerouslySetInnerHTML={{
        __html: `
        .font-serif-display {
          font-family: 'Instrument Serif', 'Playfair Display', Georgia, serif;
        }
        
        .font-sans-body {
          font-family: 'Geist', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
        }
        
        .hero-headline {
          letter-spacing: -0.02em;
          line-height: 0.95;
        }

        .section-headline {
          letter-spacing: -0.01em;
          line-height: 1.05;
        }

        .quiet-bloom {
          background: radial-gradient(circle at center, rgba(201, 162, 75, 0.3) 0%, rgba(201, 162, 75, 0) 70%);
          filter: blur(60px);
          animation: breathe 8s ease-in-out infinite alternate;
        }
        
        @keyframes breathe {
          0% { opacity: 0.5; transform: scale(0.95); }
          100% { opacity: 0.8; transform: scale(1.05); }
        }

        .hairline-divider {
          height: 1px;
          background-color: rgba(18, 18, 17, 0.08);
        }
        
        .glass-nav {
          background: rgba(253, 251, 247, 0.8);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }
      `}} />

      {/* Subtle Background Ornament */}
      <img src={goldEmblem} alt="" className="absolute top-0 right-0 w-[800px] h-[800px] opacity-[0.02] pointer-events-none translate-x-1/3 -translate-y-1/3" />

      {/* Navigation */}
      <nav className={`fixed top-0 w-full z-50 transition-all duration-500 font-sans-body ${scrolled ? 'py-4 glass-nav' : 'py-6'}`}>
        <div className="max-w-7xl mx-auto px-8 flex items-center justify-between">
          <div className="flex items-center gap-12">
            <a href="#" className="flex items-center gap-3">
              <img src={goldEmblem} alt="Ultradia Logo" className="h-8 w-auto" />
              <span className="text-xl font-serif-display font-medium tracking-tight">Ultradia</span>
            </a>
            <div className="hidden md:flex gap-8 text-sm text-[#121211]/60">
              <a href="#why-it-works" className="hover:text-[#121211] transition-colors">Why it works</a>
              <a href="#ritual" className="hover:text-[#121211] transition-colors">The rhythm</a>
              <a href="#results" className="hover:text-[#121211] transition-colors">Progress</a>
              <a href="#pricing" className="hover:text-[#121211] transition-colors">Pricing</a>
            </div>
          </div>
          <div className="flex items-center gap-6 text-sm">
            <a href="#" className="text-[#121211]/60 hover:text-[#121211] transition-colors hidden sm:block">Sign in</a>
            <button className="bg-[#6B1414] text-[#FDFBF7] px-5 py-2.5 rounded-full hover:bg-[#551010] transition-all duration-300">
              Start free trial
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative pt-24 pb-16 px-8 flex flex-col items-center text-center">
        {/* The singular calm gradient bloom */}
        <div className="absolute top-[20%] left-1/2 -translate-x-1/2 w-[600px] h-[600px] quiet-bloom -z-10 pointer-events-none"></div>

        <div className="inline-flex items-center gap-2 px-3 py-1 mb-6 border border-[#121211]/10 rounded-full text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/60">
          <span className="w-1.5 h-1.5 rounded-full bg-[#AD893E] animate-pulse"></span>
          Built for meaningful work
        </div>

        <h1 className="text-5xl md:text-[6rem] font-serif-display font-medium hero-headline max-w-5xl mx-auto mb-6 text-[#121211]">
          Growth.<br />
          <span className="text-[#AD893E]">Delivered.</span> Daily.
        </h1>

        <p className="text-lg md:text-xl font-sans-body text-[#121211]/60 max-w-2xl mx-auto mb-7 font-light leading-relaxed">
          You already know what matters. Ultradia gives you a rhythm, a room, and a record of the work you moved forward.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 mb-8 font-sans-body">
          <button className="bg-[#6B1414] text-[#FDFBF7] px-8 py-3.5 rounded-full text-base hover:bg-[#551010] transition-all duration-300 shadow-xl shadow-black/5">
            Start 7-day free trial
          </button>
          <a href="#why-it-works" className="bg-white/50 border border-[#121211]/10 text-[#121211] px-8 py-3.5 rounded-full text-base hover:bg-white transition-all duration-300 flex items-center justify-center gap-2 backdrop-blur-sm">
            Why it works <ArrowRight size={18} className="opacity-50" />
          </a>
        </div>

        {/* One connected progression: presence creates commitment, commitment creates evidence. */}
        <div className="w-full max-w-6xl mx-auto mt-0 pt-4 font-sans-body text-left">
          <div className="flex flex-col md:flex-row md:items-start">
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-3">
                <span className="text-4xl font-serif-display text-[#AD893E] leading-none">01</span>
                <span className="text-[11px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold">Presence</span>
              </div>
              <div className="text-base font-medium mb-2 text-[#121211]">Virtual Coworking</div>
              <div className="text-sm text-[#121211]/60 font-light leading-relaxed max-w-xs">A quiet place to begin, with other people already doing the work beside you.</div>
            </div>

            <div className="hidden md:flex items-center px-7 pt-5 text-[#AD893E]/60" aria-hidden="true">
              <ArrowRight size={22} strokeWidth={1.25} />
            </div>

            <div className="flex-1 mt-8 md:mt-0">
              <div className="flex items-center gap-3 mb-3">
                <span className="text-4xl font-serif-display text-[#AD893E] leading-none">02</span>
                <span className="text-[11px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold">Commitment</span>
              </div>
              <div className="text-base font-medium mb-2 text-[#121211]">Collaborative Accountability</div>
              <div className="text-sm text-[#121211]/60 font-light leading-relaxed max-w-xs">Make a commitment, show up for it, and let shared presence make follow-through easier.</div>
            </div>

            <div className="hidden md:flex items-center px-7 pt-5 text-[#AD893E]/60" aria-hidden="true">
              <ArrowRight size={22} strokeWidth={1.25} />
            </div>

            <div className="flex-1 mt-8 md:mt-0">
              <div className="flex items-center gap-3 mb-3">
                <span className="text-4xl font-serif-display text-[#AD893E] leading-none">03</span>
                <span className="text-[11px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold">Evidence</span>
              </div>
              <div className="text-base font-medium mb-2 text-[#121211]">Transparent Execution</div>
              <div className="text-sm text-[#121211]/60 font-light leading-relaxed max-w-xs">See the work you completed turn into a record of real, repeatable progress.</div>
            </div>
          </div>
        </div>
      </section>

      {/* Authentic product proof: show the real room, timer, and sprint-day experience. */}
      <section id="product-proof" className="py-36 px-8 bg-white/45">
        <div className="max-w-7xl mx-auto">
          <div className="max-w-3xl mb-20">
            <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
              Inside the day
            </p>
            <h2 className="text-5xl md:text-7xl font-serif-display section-headline text-[#121211]">
              This is what the work looks like when the structure is real.
            </h2>
          </div>

          <div className="space-y-28">
            <figure className="max-w-6xl mx-auto">
              <div className="bg-white border border-[#121211]/10 rounded-[2rem] p-4 md:p-7 shadow-[0_28px_72px_-34px_rgba(0,0,0,0.2)]">
                <RoomMidSprint />
              </div>
              <figcaption className="pt-8 max-w-2xl">
                <p className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-sans-body font-semibold mb-3">01 · Live room</p>
                <h3 className="text-4xl font-serif-display text-[#121211] mb-3">Begin in a room built for focus.</h3>
                <p className="text-lg text-[#121211]/60 font-sans-body font-light leading-relaxed">Work beside other people while the live room and shared timer give the sprint a clear beginning and end.</p>
              </figcaption>
            </figure>

            <figure className="max-w-6xl mx-auto">
              <div className="bg-white border border-[#121211]/10 rounded-[2rem] p-4 md:p-7 shadow-[0_28px_72px_-34px_rgba(0,0,0,0.2)]">
                <img
                  src="/__mockup/images/ultradia-sprint-day.png"
                  alt="Ultradia sprint day schedule showing 90-minute focus and recovery waves"
                  className="block w-full rounded-2xl"
                />
              </div>
              <figcaption className="pt-8 max-w-2xl">
                <p className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-sans-body font-semibold mb-3">02 · Sprint day</p>
                <h3 className="text-4xl font-serif-display text-[#121211] mb-3">See the whole day in rhythm.</h3>
                <p className="text-lg text-[#121211]/60 font-sans-body font-light leading-relaxed">Ultradian focus waves turn a vague intention into a day you can actually move through.</p>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      <div className="hairline-divider max-w-7xl mx-auto"></div>

      {/* The opening question */}
      <section className="py-40 px-8">
        <div className="max-w-4xl mx-auto text-center">
          <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
            The question beneath the question
          </p>
          <h2 className="text-5xl md:text-7xl font-serif-display section-headline mb-12 text-[#121211]">
            What would you move forward if you had a better way to focus and execute every day?
          </h2>
          <p className="text-xl md:text-2xl text-[#121211]/60 leading-relaxed font-sans-body font-light text-balance max-w-3xl mx-auto">
            The problem is rarely knowing what matters. It is turning that intention into protected time, a real commitment, and enough momentum to do it again tomorrow.
          </p>
          <a href="#why-it-works" className="inline-flex items-center gap-2 mt-12 text-sm font-sans-body font-medium text-[#6B1414] hover:text-[#551010] transition-colors">
            Find the missing structure <ArrowRight size={16} />
          </a>
        </div>
      </section>

      <div className="hairline-divider max-w-7xl mx-auto"></div>

      {/* Why the mechanisms work */}
      <section id="why-it-works" className="py-40 px-8 relative scroll-mt-24">
        <div className="max-w-7xl mx-auto">
          <div className="mb-24 max-w-3xl">
            <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
              Why Ultradia works
            </p>
            <h2 className="text-5xl md:text-7xl font-serif-display section-headline text-[#121211]">
              Focus becomes easier when the environment does some of the work for you.
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-x-16 gap-y-20 font-sans-body">
            <div>
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-6 flex items-center gap-4">
                01 <div className="h-px bg-[#121211]/10 flex-1"></div>
              </div>
              <div className="text-xs tracking-[0.16em] uppercase text-[#AD893E] font-semibold mb-4">Virtual Coworking</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211] tracking-tight">Could a room make starting feel lighter?</h3>
              <p className="text-[#121211]/60 leading-relaxed font-light">
                Join people who are ready to work. The room is quiet, the timer is shared, and you no longer have to manufacture momentum alone.
              </p>
              <a href="#ritual" className="inline-flex items-center gap-2 mt-7 text-sm font-medium text-[#6B1414] hover:text-[#551010]">Enter the room <ArrowRight size={15} /></a>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-6 flex items-center gap-4">
                02 <div className="h-px bg-[#121211]/10 flex-1"></div>
              </div>
              <div className="text-xs tracking-[0.16em] uppercase text-[#AD893E] font-semibold mb-4">Collaborative Accountability</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211] tracking-tight">What changes when you make a commitment out loud?</h3>
              <p className="text-[#121211]/60 leading-relaxed font-light">
                Choose the concrete action you will move forward. Shared presence gives that promise weight without turning your workday into a performance.
              </p>
              <a href="#ritual" className="inline-flex items-center gap-2 mt-7 text-sm font-medium text-[#6B1414] hover:text-[#551010]">Make it real <ArrowRight size={15} /></a>
            </div>
            <div>
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-6 flex items-center gap-4">
                03 <div className="h-px bg-[#121211]/10 flex-1"></div>
              </div>
              <div className="text-xs tracking-[0.16em] uppercase text-[#AD893E] font-semibold mb-4">Transparent Execution</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211] tracking-tight">How would it feel to see your effort become evidence?</h3>
              <p className="text-[#121211]/60 leading-relaxed font-light">
                Every completed sprint becomes part of a visible record. You can see the actions behind your progress—not just wait for a big outcome to tell you whether you are on track.
              </p>
              <a href="#results" className="inline-flex items-center gap-2 mt-7 text-sm font-medium text-[#6B1414] hover:text-[#551010]">See the result <ArrowRight size={15} /></a>
            </div>
          </div>
        </div>
      </section>

      {/* The repeatable ritual */}
      <section id="ritual" className="py-40 px-8 bg-[#121211] text-[#FDFBF7]">
        <div className="max-w-7xl mx-auto grid md:grid-cols-2 gap-24 items-center">
          <div>
            <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#FDFBF7]/40 font-semibold mb-8">
              What to expect
            </p>
            <h2 className="text-5xl md:text-7xl font-serif-display section-headline mb-10">
              A simple rhythm that makes the next right action easier.
            </h2>
            <p className="text-xl text-[#FDFBF7]/60 leading-relaxed font-sans-body font-light mb-16">
              You do not need to overhaul your life. You need one clear commitment, a protected sprint, recovery that is built in, and a way to recognize the progress you made.
            </p>
            
            <ul className="space-y-12 font-sans-body">
              <li className="flex gap-6">
                <div className="text-[#AD893E] text-sm font-mono mt-1 opacity-80">01</div>
                <div>
                  <div className="text-xl font-medium mb-2">Choose your commitment</div>
                  <div className="text-[#FDFBF7]/50 font-light leading-relaxed">Name the concrete action that would make today feel meaningful.</div>
                </div>
              </li>
              <li className="flex gap-6">
                <div className="text-[#AD893E] text-sm font-mono mt-1 opacity-80">02</div>
                <div>
                  <div className="text-xl font-medium mb-2">Start a sprint &amp; enter a live sprint</div>
                  <div className="text-[#FDFBF7]/50 font-light leading-relaxed">Work beside other people through 75 protected minutes, with the shared timer holding the boundary.</div>
                </div>
              </li>
              <li className="flex gap-6">
                <div className="text-[#AD893E] text-sm font-mono mt-1 opacity-80">03</div>
                <div>
                  <div className="text-xl font-medium mb-2">Recover and disconnect, then repeat</div>
                  <div className="text-[#FDFBF7]/50 font-light leading-relaxed">Fifteen minutes of recovery keeps the rhythm sustainable instead of turning focus into another way to burn out.</div>
                </div>
              </li>
              <li className="flex gap-6">
                <div className="text-[#AD893E] text-sm font-mono mt-1 opacity-80">04</div>
                <div>
                  <div className="text-xl font-medium mb-2">See your results build every day</div>
                  <div className="text-[#FDFBF7]/50 font-light leading-relaxed">Completed sprints and commitments become visible proof that your goals are moving.</div>
                </div>
              </li>
            </ul>
            <button className="mt-14 border border-[#FDFBF7]/25 px-6 py-3 rounded-full text-sm font-sans-body hover:bg-white hover:text-[#121211] transition-colors">
              Start your first sprint
            </button>
          </div>
          
          <figure className="relative min-h-[540px] border border-white/10 flex items-center justify-center p-5 md:p-10 overflow-hidden">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-[#C9A24B]/15 blur-[120px] rounded-full mix-blend-screen pointer-events-none"></div>
            <div className="relative z-10 w-full max-w-xl">
              <div className="mb-5 flex items-center justify-between gap-4 font-sans-body text-[10px] tracking-[0.2em] uppercase text-white/45">
                <span>One complete day</span>
                <span className="text-[#D5B563]">Ultradian method</span>
              </div>
              <div className="overflow-hidden rounded-2xl bg-[#FDFBF7] p-3 shadow-[0_28px_70px_-30px_rgba(0,0,0,0.8)]">
                <img
                  src="/__mockup/images/ultradia-ideal-day.png"
                  alt="The Ultradian Method showing an eight-hour day organized into six sprints"
                  className="block w-full rounded-xl"
                />
              </div>
              <figcaption className="mt-5 text-center font-sans-body text-sm leading-relaxed text-white/55">
                Six protected sprints, real recovery, and a clear place for tomorrow to begin.
              </figcaption>
            </div>
          </figure>
        </div>
      </section>

      {/* The progress destination lives inside the app, not in the marketing hero. */}
      <section id="results" className="py-40 px-8 scroll-mt-24">
        <div className="max-w-7xl mx-auto grid md:grid-cols-[0.9fr_1.1fr] gap-20 items-center">
          <div>
            <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
              The result
            </p>
            <h2 className="text-5xl md:text-7xl font-serif-display section-headline mb-10 text-[#121211]">
              Progress should be something you can see, not just hope for.
            </h2>
            <p className="text-xl text-[#121211]/60 leading-relaxed font-sans-body font-light mb-10">
              Inside Ultradia, the Results view is where the work adds up. Your completed sprints and commitments become a clear record of the momentum you are building.
            </p>
            <p className="font-sans-body text-sm leading-relaxed text-[#121211]/50 mb-10">
              Not surveillance. Not a scorecard for someone else. A compassionate, useful picture of what you have actually moved forward.
            </p>
            <button className="bg-[#6B1414] text-[#FDFBF7] px-7 py-3.5 rounded-full text-sm font-sans-body hover:bg-[#551010] transition-colors">
              Start building your record
            </button>
          </div>

          <figure className="bg-white border border-[#121211]/10 rounded-[2rem] p-4 md:p-8 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.22)]">
            <div className="text-[10px] tracking-[0.2em] uppercase text-[#121211]/40 font-sans-body font-semibold mb-5">
              Inside Ultradia
            </div>
            <img
              src="/__mockup/images/ultradia-results-dashboard.png"
              alt="Ultradia Results dashboard with an accountability score and coach guidance"
              className="block w-full rounded-xl border border-[#121211]/10"
            />
            <figcaption className="mt-6 font-sans-body text-sm leading-relaxed text-[#121211]/55">
              The destination is a clear view of the work you have completed—and a stronger reason to begin again tomorrow.
            </figcaption>
          </figure>
        </div>
      </section>

      <div className="hairline-divider max-w-7xl mx-auto"></div>

      {/* What the three mechanisms make possible */}
      <section id="social" className="py-40 px-8 relative bg-white/50">
        <div className="max-w-7xl mx-auto">
          <div className="max-w-3xl mb-24">
            <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
              Why this creates success
            </p>
            <h2 className="text-5xl md:text-7xl font-serif-display section-headline text-[#121211]">
              The work gets more consistent. The results have somewhere to come from.
            </h2>
          </div>
          <div className="grid md:grid-cols-3 gap-px bg-[#121211]/10 font-sans-body">
            <div className="bg-[#FDFBF7] p-12">
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-semibold mb-6">01 · Start</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211]">Less friction at the beginning.</h3>
              <p className="text-[#121211]/60 font-light leading-relaxed">A real room and a defined rhythm replace the endless negotiation of trying to start alone.</p>
            </div>
            <div className="bg-[#FDFBF7] p-12">
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-semibold mb-6">02 · Follow through</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211]">More of the work that matters gets finished.</h3>
              <p className="text-[#121211]/60 font-light leading-relaxed">A concrete commitment and shared presence help you stay with the action you chose.</p>
            </div>
            <div className="bg-[#FDFBF7] p-12">
              <div className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-semibold mb-6">03 · Build momentum</div>
              <h3 className="text-2xl font-serif-display mb-4 text-[#121211]">Progress becomes easier to trust.</h3>
              <p className="text-[#121211]/60 font-light leading-relaxed">When your execution is visible, the next day is not a fresh guess. It is the next step in a record you can see.</p>
            </div>
          </div>
        </div>
      </section>

      <div className="hairline-divider max-w-7xl mx-auto"></div>

      {/* Pricing */}
      <section id="pricing" className="py-40 px-8">
        <div className="max-w-6xl mx-auto">
          <p className="text-[11px] font-sans-body tracking-[0.2em] uppercase text-[#121211]/40 font-semibold mb-8">
            Pricing
          </p>
          <h2 className="text-5xl md:text-7xl font-serif-display section-headline mb-8 text-[#121211] max-w-4xl">
            The same rhythm, priced simply.
          </h2>
          <p className="text-xl text-[#121211]/60 font-sans-body font-light mb-16 max-w-2xl">
            Seven days free with no card required. Every plan includes the full product: live rooms, planning, recovery timers, and follow-through.
          </p>

          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-6 font-sans-body">
            {PRICING_TIERS.map((plan, index) => (
              <article
                key={plan.tier}
                className={`rounded-2xl bg-white p-8 md:p-9 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl ${
                  index === 0 ? "border-2 border-[#AD893E] shadow-[0_20px_50px_-30px_rgba(173,137,62,0.45)]" : "border border-[#121211]/10 shadow-black/5"
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[10px] tracking-[0.2em] uppercase text-[#AD893E] font-semibold">{plan.tier}</p>
                    <h3 className="mt-3 text-2xl font-serif-display text-[#121211]">{plan.name}</h3>
                  </div>
                  <span className="rounded-full bg-[#EAE4D3] px-2.5 py-1 text-[10px] font-medium text-[#806327]">{plan.audience}</span>
                </div>
                <div className="mt-7 flex items-baseline gap-2">
                  <span className="text-5xl font-semibold text-[#121211]">{plan.monthly}</span>
                  {plan.monthly !== "Custom" && <span className="text-[#121211]/60">/ month</span>}
                </div>
                {plan.annual ? (
                  <p className="mt-2 text-sm text-[#121211]/50">or {plan.annual} annually</p>
                ) : (
                  <p className="mt-2 text-sm text-[#121211]/50">A plan shaped around your organization.</p>
                )}
                <p className="mt-6 min-h-[72px] text-sm leading-relaxed text-[#121211]/60">{plan.description}</p>
                <button className={`mt-8 w-full rounded-full py-3.5 text-sm transition-colors ${
                  index === 0 ? "bg-[#AD893E] text-[#FDFBF7] hover:bg-[#97772F]" : "border border-[#6B1414] text-[#6B1414] hover:bg-[#6B1414] hover:text-[#FDFBF7]"
                }`}>
                  {plan.monthly === "Custom" ? "Talk with us" : "Start for free"}
                </button>
              </article>
            ))}
          </div>

          <div className="mt-12 text-center font-sans-body">
            <button className="bg-[#6B1414] text-[#FDFBF7] px-10 py-5 rounded-full text-lg hover:bg-[#551010] transition-all duration-300 shadow-xl shadow-black/5">
              Start your free trial
            </button>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-40 px-8 bg-[#121211] text-center text-[#FDFBF7] relative overflow-hidden">
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] quiet-bloom pointer-events-none opacity-30 mix-blend-screen"></div>
        <div className="max-w-4xl mx-auto relative z-10">
          <h2 className="text-5xl md:text-7xl font-serif-display section-headline mb-12">
            Tomorrow, the time for focus is on the calendar, or it isn't.
          </h2>
          <p className="text-2xl font-sans-body text-[#FDFBF7]/60 font-light mb-16">
            Focus on today. Give tomorrow a place to begin.
          </p>
          <button className="bg-[#6B1414] text-[#FDFBF7] px-10 py-5 rounded-full text-lg font-sans-body hover:bg-[#551010] hover:scale-105 transition-all duration-300">
            Start 7-day free trial
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-16 px-8 border-t border-[#121211]/10 bg-[#FDFBF7] font-sans-body text-sm text-[#121211]/40">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-3">
            <img src={goldEmblem} alt="Ultradia Logo" className="h-6 w-auto opacity-80" />
            <span>© {new Date().getFullYear()} Ultradia. All rights reserved.</span>
          </div>
          <div className="flex gap-8">
            <a href="#" className="hover:text-[#121211] transition-colors">Privacy</a>
            <a href="#" className="hover:text-[#121211] transition-colors">Terms</a>
            <a href="#" className="hover:text-[#121211] transition-colors">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
