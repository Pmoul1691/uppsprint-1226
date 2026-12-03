import React, { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Flame,
  Menu,
  Play,
  Target,
  Users,
  X,
} from "lucide-react";
import goldEmblem from "./assets/gold-emblem.svg";

const commitments = [
  { label: "Shape the first three slides of the launch plan", owner: "You", done: true },
  { label: "Send the draft to Priya before lunch", owner: "You", done: true },
  { label: "Write the follow-up questions for tomorrow", owner: "You", done: false },
];

const members = [
  { initials: "AR", name: "Ari R.", work: "Q2 hiring plan", tone: "bg-[#d8b7a6]" },
  { initials: "JM", name: "Jules M.", work: "Chapter 3 edits", tone: "bg-[#bdc9bb]" },
  { initials: "SK", name: "Sana K.", work: "Client presentation", tone: "bg-[#c7b9d0]" },
  { initials: "LT", name: "Leo T.", work: "Ship v1.4", tone: "bg-[#d6c394]" },
];

function Button({
  children,
  onClick,
  dark = false,
  className = "",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  dark?: boolean;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition-all duration-300 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b88745] ${
        dark
          ? "bg-[#25231f] text-[#fffaf1] hover:bg-[#3a342b]"
          : "bg-[#bf9148] text-[#2b241b] hover:bg-[#d0a45e]"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function DashboardPreview({ onStart }: { onStart: () => void }) {
  return (
    <div className="relative mx-auto w-full max-w-[1120px] overflow-hidden rounded-[28px] border border-[#d8cdbb] bg-[#fbf7ef] shadow-[0_30px_90px_rgba(67,51,31,0.15)]">
      <div className="flex items-center justify-between border-b border-[#e2d8c8] bg-[#fffaf2] px-5 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <img src={goldEmblem} alt="Ultradia" className="h-7 w-7" />
          <span className="font-['Instrument_Serif'] text-xl text-[#302b25]">Ultradia</span>
          <span className="hidden rounded-full bg-[#f1eadc] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#887456] sm:inline-flex">
            Member dashboard
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#897c6b]">
          <span className="hidden sm:inline">Tuesday, October 8</span>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[#d9c4a2] font-bold text-[#5f482b]">JC</span>
        </div>
      </div>

      <div className="grid gap-5 p-5 sm:p-7 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#a3773c]">Wednesday, October 9</p>
              <h3 className="font-['Instrument_Serif'] text-3xl leading-none text-[#292621] sm:text-4xl">Make the launch easy to say yes to.</h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[#827668]">One meaningful outcome for today. Everything else can wait.</p>
            </div>
            <div className="hidden items-center gap-1 rounded-full bg-[#f5ead5] px-3 py-1.5 text-xs font-bold text-[#89662f] sm:flex"><Flame size={13} /> 12 day streak</div>
          </div>

          <div className="rounded-2xl border border-[#dbcdb7] bg-[#fffaf1] p-5 transition-transform duration-300 hover:-translate-y-1">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#a3773c]"><Target size={15} /> Today&apos;s outcome</div>
              <span className="rounded-full bg-[#e8f0e3] px-2.5 py-1 text-[10px] font-bold text-[#557053]">On track</span>
            </div>
            <p className="text-lg font-semibold leading-snug text-[#302b25]">Send the launch plan to Priya before lunch.</p>
            <div className="mt-5 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#eadfce]"><div className="h-full w-[68%] rounded-full bg-[#b88745]" /></div>
              <span className="font-mono text-xs font-bold text-[#8b6a40]">68%</span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#e0d5c5] bg-[#fffdf8] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#39332b]">Today&apos;s commitments</h4>
              <span className="text-xs text-[#998d7d]">2 of 3 complete</span>
            </div>
            <div className="space-y-3">
              {commitments.map((item) => (
                <div key={item.label} className="flex items-start gap-3 text-sm">
                  <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${item.done ? "border-[#b88745] bg-[#b88745] text-[#fffaf1]" : "border-[#ccbda7] text-transparent"}`}><Check size={12} strokeWidth={3} /></span>
                  <span className={item.done ? "text-[#948878] line-through" : "font-semibold text-[#39332b]"}>{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#292722] p-5 text-[#fffaf1] sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#d1b27d]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#d1b27d]" /> Live now</div>
              <h4 className="mt-3 font-['Instrument_Serif'] text-3xl">Ultradian Timer</h4>
            </div>
            <button onClick={onStart} aria-label="Start timer" className="grid h-11 w-11 place-items-center rounded-full border border-[#c99d5b]/40 bg-[#b88745] text-[#292722] transition hover:scale-105"><Play size={17} fill="currentColor" /></button>
          </div>
          <div className="relative mx-auto my-8 grid h-52 w-52 place-items-center rounded-full" style={{ background: "conic-gradient(#c79a58 0deg 286deg, #514940 286deg 360deg)" }}>
            <div className="grid h-40 w-40 place-items-center rounded-full bg-[#292722] text-center shadow-inner shadow-black/20">
              <div><div className="font-mono text-4xl tracking-[-0.08em] text-[#fffaf1]">47:18</div><div className="mt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9d9489]">deep focus</div></div>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9d9489]">Your focus commitment</p>
            <p className="mt-2 text-sm font-semibold leading-relaxed text-[#f5ede0]">Shape the first three slides of the launch plan</p>
          </div>
          <div className="mt-5 flex items-center justify-between text-xs text-[#a9a096]"><span className="flex items-center gap-2"><Users size={14} /> 5 people working with you</span><span className="flex items-center gap-1"><Clock3 size={13} /> 90 min cycle</span></div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-[#e2d8c8] bg-[#fffaf2] px-5 py-3 text-xs text-[#827668] sm:px-7">
        <span className="font-semibold text-[#4f463b]">Your room</span><span className="text-[#d1c3b1]">/</span>
        {members.map((member) => <span key={member.name} className="flex items-center gap-1.5"><span className={`grid h-5 w-5 place-items-center rounded-full ${member.tone} text-[8px] font-bold text-[#4a4035]`}>{member.initials}</span>{member.name}</span>)}
      </div>
    </div>
  );
}

export default function OutcomeLedHomepage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [timerStarted, setTimerStarted] = useState(false);
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  const start = () => { setTimerStarted(true); scrollTo("demo"); };

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#f8f3ea] text-[#302b25] selection:bg-[#d7bf96] selection:text-[#302b25]">
      <style>{`
        @keyframes rise { from { opacity:0; transform:translateY(14px) } to { opacity:1; transform:translateY(0) } }
        .rise { animation: rise .7s ease-out both; }
        html { scroll-behavior: smooth; }
        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
          .rise { animation: none; }
          *, *::before, *::after { transition-duration: 0.01ms !important; }
        }
      `}</style>
      <nav className="sticky top-0 z-30 border-b border-[#dfd4c2]/80 bg-[#f8f3ea]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
          <button onClick={() => scrollTo("top")} className="flex items-center gap-2.5">
            <img src={goldEmblem} alt="Ultradia emblem" className="h-8 w-8" />
            <span className="font-['Instrument_Serif'] text-2xl tracking-tight">Ultradia</span>
          </button>
          <div className="hidden items-center gap-8 text-sm font-semibold text-[#7e7163] md:flex">
            <button onClick={() => scrollTo("demo")} className="transition-colors hover:text-[#302b25]">The dashboard</button>
            <button onClick={() => scrollTo("method")} className="transition-colors hover:text-[#302b25]">How it works</button>
            <button onClick={() => scrollTo("stories")} className="transition-colors hover:text-[#302b25]">For ambitious people</button>
          </div>
          <div className="flex items-center gap-3">
            <button className="hidden text-sm font-semibold text-[#7e7163] hover:text-[#302b25] sm:block">Sign in</button>
            <Button onClick={start}>Start free <ArrowRight size={15} /></Button>
            <button onClick={() => setMenuOpen(!menuOpen)} className="grid h-10 w-10 place-items-center rounded-full border border-[#ddcfba] md:hidden" aria-label="Toggle menu">{menuOpen ? <X size={18} /> : <Menu size={18} />}</button>
          </div>
        </div>
        {menuOpen && <div className="border-t border-[#dfd4c2] px-5 py-4 md:hidden"><div className="flex flex-col gap-4 text-left text-sm font-semibold text-[#6f6254]"><button onClick={() => { scrollTo("demo"); setMenuOpen(false); }}>The dashboard</button><button onClick={() => { scrollTo("method"); setMenuOpen(false); }}>How it works</button><button onClick={() => { scrollTo("stories"); setMenuOpen(false); }}>For ambitious people</button></div></div>}
      </nav>

      <section id="top" className="relative px-5 pb-20 pt-20 sm:px-8 sm:pb-28 sm:pt-28">
        <div className="pointer-events-none absolute left-1/2 top-10 h-[420px] w-[700px] -translate-x-1/2 rounded-full bg-[#dfcda9]/25 blur-3xl" />
        <div className="relative mx-auto max-w-5xl text-center">
          <div className="rise mb-7 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#97703b]"><span className="h-1.5 w-1.5 rounded-full bg-[#bf9148]" /> A daily ritual for meaningful work</div>
          <h1 className="rise font-['Instrument_Serif'] text-6xl leading-[0.93] tracking-[-0.04em] text-[#302b25] sm:text-8xl lg:text-[9.5rem]" style={{ animationDelay: "80ms" }}>Growth.<br /><span className="text-[#af8350]">Delivered.</span> Daily.</h1>
          <p className="rise mx-auto mt-8 max-w-xl text-lg leading-relaxed text-[#74685b] sm:text-xl" style={{ animationDelay: "160ms" }}>Choose one outcome. Give it ninety quiet minutes. Leave with proof that your day moved.</p>
          <div className="rise mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row" style={{ animationDelay: "240ms" }}><Button onClick={start} className="w-full sm:w-auto">Start making progress <ArrowRight size={16} /></Button><button onClick={() => scrollTo("demo")} className="flex items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-[#766958] transition hover:bg-[#eee5d6] hover:text-[#302b25]"><Play size={15} /> See it in action</button></div>
          <p className="mt-5 text-xs text-[#a19484]">7 days free · No card to start · Cancel anytime</p>
        </div>
      </section>

      <section id="demo" className="scroll-mt-20 px-5 pb-28 sm:px-8">
        <div className="mx-auto mb-9 flex max-w-[1120px] flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-[#a3773c]">Proof, not promises</p><h2 className="font-['Instrument_Serif'] text-4xl leading-none sm:text-5xl">Your next meaningful outcome,<br className="hidden sm:block" /> already in view.</h2></div><p className="max-w-xs text-sm leading-relaxed text-[#897c6b]">A calm execution dashboard that makes starting — and finishing — feel obvious.</p></div>
        <DashboardPreview onStart={() => setTimerStarted(true)} />
        {timerStarted && <p className="mx-auto mt-4 max-w-[1120px] text-right text-xs font-semibold text-[#98703b]">Timer is running. Your room is holding the focus.</p>}
      </section>

      <section id="method" className="border-y border-[#ded2c0] bg-[#eee5d7] px-5 py-24 sm:px-8 sm:py-32">
        <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
          <div><p className="mb-5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#9a713d]">The daily ritual</p><h2 className="font-['Instrument_Serif'] text-5xl leading-[0.94] sm:text-7xl">One outcome.<br />Ninety minutes.</h2></div>
          <div className="border-t border-[#cdbc9f] pt-5"><p className="max-w-2xl text-xl leading-relaxed text-[#665b4e]">At the start of a sprint, you name what “done” looks like. The timer protects it. The room makes it easier to keep. Your dashboard remembers what moved.</p><div className="mt-7 flex flex-wrap gap-3 text-xs font-bold text-[#8e693b]"><span className="rounded-full border border-[#cdbc9f] px-3 py-2">75 min focus</span><span className="rounded-full border border-[#cdbc9f] px-3 py-2">15 min recovery</span><span className="rounded-full border border-[#cdbc9f] px-3 py-2">One visible outcome</span></div></div>
        </div>
      </section>

      <section className="px-5 pb-24 pt-20 sm:px-8 sm:pb-32"><div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-8 rounded-[28px] bg-[#bf9148] px-7 py-12 sm:flex-row sm:items-center sm:px-12"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#624a2d]">Tomorrow can be different</p><h2 className="mt-4 max-w-xl font-['Instrument_Serif'] text-4xl leading-none text-[#30251a] sm:text-5xl">Start with one outcome. See what changes.</h2></div><Button dark onClick={start} className="shrink-0">Try Ultradia free <ArrowRight size={16} /></Button></div></section>
      <footer className="border-t border-[#ded2c0] px-5 py-8 text-xs text-[#958878] sm:px-8"><div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 sm:flex-row sm:items-center"><div className="flex items-center gap-2"><img src={goldEmblem} alt="" className="h-6 w-6" /> <span className="font-['Instrument_Serif'] text-lg text-[#5c5043]">Ultradia</span><span className="ml-2">© 2024</span></div><div className="flex gap-5"><button className="hover:text-[#302b25]">Privacy</button><button className="hover:text-[#302b25]">Terms</button><button className="hover:text-[#302b25]">Contact</button><button className="flex items-center gap-1 hover:text-[#302b25]">English <ChevronDown size={12} /></button></div></div></footer>
    </main>
  );
}