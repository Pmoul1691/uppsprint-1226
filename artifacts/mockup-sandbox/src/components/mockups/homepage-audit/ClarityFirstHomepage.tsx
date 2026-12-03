import { useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, Clock3, Menu, Play, Users, X } from "lucide-react";
import "./_group.css";

const serif = { fontFamily: "'DM Sans', var(--font-body), sans-serif" };

function Logo() {
  return <svg aria-hidden="true" viewBox="0 0 100 100" className="h-8 w-8 text-[var(--accent)]"><g fill="currentColor"><circle cx="50" cy="18" r="14"/><circle cx="78" cy="34" r="14"/><circle cx="78" cy="66" r="14"/><circle cx="50" cy="82" r="14"/><circle cx="22" cy="66" r="14"/><circle cx="22" cy="34" r="14"/><circle cx="50" cy="50" r="13" fill="var(--bg-primary)"/></g></svg>;
}

function Brand({ children = "UpSprint.io" }: { children?: ReactNode }) {
  return <span className="text-[var(--brand-word)]">{children}</span>;
}

function Button({ children, onClick, dark = false }: { children: ReactNode; onClick?: () => void; dark?: boolean }) {
  return <button onClick={onClick} className={`inline-flex items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${dark ? "bg-[var(--bg-dark)] text-[var(--surface)] hover:bg-[#354e56]" : "bg-[var(--accent)] text-[var(--action-text)] hover:bg-[var(--accent-hover)] shadow-[var(--shadow-cta)]"}`}>{children}</button>;
}

function SprintCard({ onStart }: { onStart: () => void }) {
  const [started, setStarted] = useState(false);
  return <div className="relative overflow-hidden rounded-[2rem] border border-[var(--border-light)] bg-[var(--marketing-card)] p-4 shadow-[var(--shadow-lg)] sm:p-6">
    <div className="flex items-center justify-between border-b border-[var(--border-light)] pb-4">
      <div><p className="font-mono text-[10px] font-bold tracking-[.18em] text-[var(--accent)]">TODAY · 10:30</p><p className="mt-1 text-sm font-semibold">One clear thing to begin.</p></div>
      <span className="rounded-full bg-[var(--section-tint)] px-3 py-1.5 text-[10px] font-semibold text-[var(--text-secondary)]">2 sprints planned</span>
    </div>
    <div className="py-6">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-[var(--text-secondary)]"><span className="h-2 w-2 rounded-full bg-[var(--warm-complete)]"/>{started ? "Sprint in progress" : "Your next commitment"}</div>
      <h3 style={serif} className="mt-3 max-w-sm text-4xl leading-[.96] tracking-[-.035em]">Prepare the pricing report</h3>
      <p className="mt-3 text-sm text-[var(--text-secondary)]">45 minutes · Due today</p>
    </div>
    <button onClick={() => { setStarted(true); onStart(); }} className="flex w-full items-center justify-between rounded-2xl bg-[var(--marketing-crimson)] px-5 py-4 text-left text-white transition-colors hover:bg-[var(--marketing-crimson-dark)]">
      <span className="flex items-center gap-3 text-sm font-semibold"><span className="grid h-8 w-8 place-items-center rounded-full bg-white/15">{started ? <Check size={15}/> : <Play size={13} fill="currentColor"/>}</span>{started ? "Sprint started" : "Start this sprint"}</span><ArrowRight size={18}/>
    </button>
    <p className="mt-4 text-center text-[11px] text-[var(--text-secondary)]">{started ? "Your timer has the next 45 minutes." : "The timer takes it from there."}</p>
  </div>;
}

function RhythmStep({ number, title, copy, accent }: { number: string; title: string; copy: string; accent?: boolean }) {
  return <div className="flex gap-4"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border text-sm font-semibold ${accent ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border-light)] bg-[var(--surface)] text-[var(--accent)]"}`}>{number}</span><div><h3 className="font-semibold">{title}</h3><p className="mt-1 max-w-xs text-sm leading-relaxed text-[var(--text-secondary)]">{copy}</p></div></div>;
}

const faqs = [["What happens during a sprint?", "Choose one important commitment, start the timer, and work without distractions. When it ends, record what moved forward and take a real recovery break."], ["Do I have to use virtual coworking?", "No. UpSprint.io works solo, with optional quiet coworking when shared presence would help. Cameras are always optional."], ["Is there a free trial?", "Yes. Start with 7 days free, no card required. Cancel anytime inside the app."]];

export function ClarityFirstHomepage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [modal, setModal] = useState(false);
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  const start = () => { setModal(true); };
  return <div id="clarity-top" className="homepage-audit min-h-screen overflow-x-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
    <header className="sticky top-0 z-40 border-b border-[var(--border-light)] bg-[var(--bg-primary)]/95 backdrop-blur-md">
      <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between px-6 lg:px-10">
        <button onClick={() => scrollTo("clarity-top")} className="flex items-center gap-3"><Logo/><span className="text-xl font-semibold tracking-[-.04em]"><Brand/></span></button>
        <nav className="hidden items-center gap-7 text-sm lg:flex"><button onClick={() => scrollTo("rhythm")}>How it works</button><button onClick={() => scrollTo("presence")}>Coworking</button><button onClick={() => scrollTo("answers")}>Questions</button><Button onClick={start}>Start for free <ArrowRight size={16}/></Button></nav>
        <button className="p-2 lg:hidden" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? "Close menu" : "Open menu"}>{menuOpen ? <X/> : <Menu/>}</button>
      </div>
      {menuOpen && <nav className="border-t border-[var(--border-light)] px-6 py-5 lg:hidden"><div className="flex flex-col gap-4 text-base"><button className="text-left" onClick={() => { scrollTo("rhythm"); setMenuOpen(false); }}>How it works</button><button className="text-left" onClick={() => { scrollTo("presence"); setMenuOpen(false); }}>Coworking</button><button className="text-left" onClick={() => { scrollTo("answers"); setMenuOpen(false); }}>Questions</button><Button onClick={start}>Start for free</Button></div></nav>}
    </header>
    <main>
      <section className="relative border-b border-[var(--border-light)] px-6 pb-16 pt-14 sm:px-8 sm:pb-24 sm:pt-20">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.08fr_.92fr] lg:gap-16">
          <div><p className="mb-5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[var(--accent)]"><span className="h-2 w-2 rounded-full bg-[var(--accent)]"/> A calmer way to make progress</p>
            <h1 style={serif} className="max-w-3xl text-6xl leading-[.91] tracking-[-.055em] sm:text-7xl lg:text-[6.7rem]">Know what to do.<br/><span className="text-[var(--brand-word)]">Then do it.</span></h1>
            <p className="mt-7 max-w-lg text-lg leading-[1.6] text-[var(--text-secondary)] sm:text-xl">UpSprint.io turns one meaningful commitment into a focused sprint, with just enough shared presence to help you start and finish.</p>
            <div className="mt-8 flex flex-col items-start gap-3 sm:flex-row sm:items-center"><Button onClick={start}>Start your free trial <ArrowRight size={18}/></Button><button onClick={() => scrollTo("rhythm")} className="inline-flex items-center gap-2 px-2 py-3 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)]"><Clock3 size={16}/> See the rhythm</button></div>
            <p className="mt-5 text-xs text-[var(--text-light)]">7 days free · No card required · Cancel anytime</p>
          </div>
          <div className="relative lg:pt-8"><div className="absolute -right-8 -top-2 hidden h-24 w-24 rounded-full border border-[var(--accent)]/25 lg:block"/><SprintCard onStart={() => {}}/><p className="mt-4 text-center font-mono text-[10px] tracking-[.14em] text-[var(--text-light)]">A COMMITMENT YOU CAN SEE · A SPRINT YOU CAN FINISH</p></div>
        </div>
      </section>
      <section className="border-b border-[var(--border-light)] bg-[var(--section-tint)] px-6 py-10 sm:px-8"><div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 sm:flex-row sm:items-center"><p className="max-w-md text-lg leading-relaxed">Meaningful work gets lighter when the next step is already waiting.</p><div className="flex gap-8"><div><b className="text-2xl">30–90</b><p className="mt-1 text-[10px] uppercase tracking-[.14em] text-[var(--text-secondary)]">minutes focus</p></div><div><b className="text-2xl">10–30</b><p className="mt-1 text-[10px] uppercase tracking-[.14em] text-[var(--text-secondary)]">minutes recover</p></div></div></div></section>
      <section id="rhythm" className="scroll-mt-20 bg-[var(--bg-white)] px-6 py-20 sm:px-8 sm:py-28"><div className="mx-auto grid max-w-6xl gap-14 lg:grid-cols-[.82fr_1.18fr] lg:gap-24"><div><p className="mb-5 text-[10px] font-bold uppercase tracking-[.2em] text-[var(--accent)]">The UpSprint rhythm</p><h2 style={serif} className="max-w-md text-5xl leading-[.94] tracking-[-.04em] sm:text-6xl">A small promise, kept on purpose.</h2><p className="mt-6 max-w-md text-lg leading-[1.65] text-[var(--text-secondary)]">No endless task lists. No elaborate setup. Just a clear commitment and a container strong enough to carry it.</p></div><div className="space-y-8 rounded-[2rem] border border-[var(--border-light)] bg-[var(--section-tint)] p-6 sm:p-10"><RhythmStep number="01" title="Name one thing" copy="Turn a vague intention into a concrete commitment you can point to." accent/><RhythmStep number="02" title="Work in a sprint" copy="Get a clean start, a quiet timer, and enough runway for meaningful work."/><RhythmStep number="03" title="Leave evidence" copy="Record what moved. Let finished work make the next decision easier."/></div></div></section>
      <section id="presence" className="scroll-mt-20 border-y border-[var(--border-light)] bg-[var(--bg-dark)] px-6 py-20 text-[var(--surface)] sm:px-8 sm:py-28"><div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1fr_1fr] lg:gap-24"><div><p className="mb-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#e1a0a0]">Shared presence, not pressure</p><h2 style={serif} className="max-w-lg text-5xl leading-[.94] tracking-[-.04em] sm:text-6xl">Work beside people who are working too.</h2><p className="mt-6 max-w-md text-lg leading-[1.65] text-[#b7c8ca]">Join a quiet room, say what you are about to do, and get on with it. Cameras are optional. Small talk is not the point.</p><button onClick={() => scrollTo("answers")} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-[#f3c1bd] hover:text-white">See how coworking works <ArrowRight size={17}/></button></div><div className="grid grid-cols-2 gap-3 rounded-[2rem] border border-white/10 bg-white/5 p-3 sm:p-5"><div className="col-span-2 flex items-center justify-between border-b border-white/10 px-2 pb-4 text-[10px] font-mono tracking-[.15em] text-[#b7c8ca]"><span>QUIET ROOM · 4 PEOPLE</span><span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#8cb9a7]"/> LIVE</span></div>{[["JM","Outline the Q3 sales deck"],["RA","Clear the inbox to zero"],["SP","Edit chapter three"],["YOU","Prepare the pricing report"]].map(([initials, task], i) => <div key={initials} className={`rounded-2xl p-4 ${i === 3 ? "bg-[var(--marketing-crimson)]" : "bg-white/10"}`}><div className="flex items-center justify-between"><span className="grid h-9 w-9 place-items-center rounded-full bg-[#789396] text-xs font-semibold">{initials}</span><span className="text-[10px] text-white/50">90:00</span></div><p className="mt-5 truncate text-xs text-white/80">{task}</p><div className="mt-3 h-1 rounded-full bg-white/15"><div className="h-full w-1/3 rounded-full bg-[#e1a0a0]"/></div></div>)}</div></div></section>
      <section id="answers" className="scroll-mt-20 bg-[var(--bg-primary)] px-6 py-20 sm:px-8 sm:py-28"><div className="mx-auto grid max-w-5xl gap-12 lg:grid-cols-[.75fr_1.25fr]"><div><p className="mb-5 text-[10px] font-bold uppercase tracking-[.2em] text-[var(--accent)]">Before you begin</p><h2 style={serif} className="text-5xl leading-[.94] tracking-[-.04em] sm:text-6xl">Less to decode.</h2><p className="mt-5 max-w-xs text-lg leading-relaxed text-[var(--text-secondary)]">Everything you need to understand the first step.</p></div><div className="rounded-[1.5rem] border border-[var(--border-light)] bg-[var(--marketing-card)] px-6 sm:px-8">{faqs.map(([q, a]) => <details key={q} className="group border-b border-[var(--border-light)] last:border-0"><summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-5 text-base font-semibold"><span>{q}</span><ChevronDown size={18} className="shrink-0 text-[var(--accent)] transition-transform group-open:rotate-180"/></summary><p className="max-w-xl pb-5 text-sm leading-[1.65] text-[var(--text-secondary)]">{a}</p></details>)}</div></div></section>
      <section className="bg-[var(--marketing-crimson)] px-6 py-20 text-center text-white sm:px-8 sm:py-28"><div className="mx-auto max-w-3xl"><p className="mb-5 text-[10px] font-bold uppercase tracking-[.2em] text-white/70">Start with the thing that matters</p><h2 style={serif} className="text-5xl leading-[.95] tracking-[-.04em] sm:text-7xl">Your next sprint can start today.</h2><Button dark onClick={start}>Start for free <ArrowRight size={18}/></Button><p className="mt-5 text-xs text-white/65">7 days free · No card to start</p></div></section>
    </main>
    <footer className="border-t border-[var(--border-light)] bg-[var(--surface)] px-6 py-10"><div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-5 text-center sm:flex-row sm:text-left"><div className="flex items-center gap-3"><Logo/><div><p className="font-semibold"><Brand/></p><p className="text-xs text-[var(--text-secondary)]">The work still has to get done.</p></div></div><p className="text-xs text-[var(--text-light)]">© 2025 1691 Inc.</p></div></footer>
    {modal && <div className="fixed inset-0 z-50 grid place-items-center bg-[var(--bg-dark)]/45 p-5" role="dialog" aria-modal="true"><div className="w-full max-w-md rounded-[2rem] bg-[var(--surface)] p-7 shadow-[var(--shadow-lg)]"><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--accent)]">Your first step</p><h2 style={serif} className="mt-3 text-4xl leading-none">Name the work.</h2></div><button onClick={() => setModal(false)} aria-label="Close dialog"><X/></button></div><p className="mt-5 text-sm leading-relaxed text-[var(--text-secondary)]">This preview keeps the next step local. In the product, this is where your first concrete commitment begins.</p><div className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4 text-sm text-[var(--text-secondary)]">Example: “Send the proposal to Maya”</div><Button onClick={() => setModal(false)} className="mt-5 w-full">Continue to my sprint <ArrowRight size={16}/></Button></div></div>}
  </div>;
}