import React from 'react';
import { ArrowRight, Check, Play, MicOff, Video, Clock } from 'lucide-react';

export function BoldEditorial() {
  return (
    <div className="min-h-screen bg-[#fdf9f3] text-[#1c1a17] font-sans selection:bg-[#d94824] selection:text-white">
      <style dangerouslySetInnerHTML={{ __html: `
        .font-serif { font-family: 'Fraunces', serif; }
        .font-sans { font-family: 'DM Sans', sans-serif; }
      `}} />

      {/* Nav */}
      <nav className="max-w-5xl mx-auto px-6 py-8 flex justify-between items-center">
        <div className="font-serif text-2xl font-bold tracking-tight">Ultradia</div>
        <div className="hidden md:flex items-center gap-8 text-sm font-medium">
          <a href="#how" className="hover:text-[#d94824] transition-colors">How it works</a>
          <a href="#method" className="hover:text-[#d94824] transition-colors">The Method</a>
          <a href="#pricing" className="hover:text-[#d94824] transition-colors">Pricing</a>
          <a href="#" className="hover:text-[#d94824] transition-colors">Sign in</a>
        </div>
      </nav>

      {/* Hero */}
      <header className="max-w-4xl mx-auto px-6 pt-24 pb-16 md:pt-32 md:pb-24">
        <div className="inline-block border border-[#1c1a17]/20 rounded-full px-4 py-1.5 text-xs font-bold tracking-widest uppercase mb-8 text-[#d94824]">
          Live virtual coworking · Never work alone
        </div>
        <h1 className="font-serif text-5xl md:text-7xl font-bold leading-[1.05] tracking-tight mb-8">
          Working alone is the loneliest way to do your best work.
        </h1>
        <p className="text-xl md:text-2xl text-[#1c1a17]/80 max-w-2xl leading-relaxed mb-12">
          Drop into a live focus room. Cameras on, mics muted. Execute your most important work alongside a small group of people doing the exact same thing.
        </p>
        <div className="flex flex-col sm:flex-row items-start gap-4">
          <button className="bg-[#d94824] hover:bg-[#b83b1b] text-white px-8 py-4 rounded font-bold text-lg transition-colors flex items-center gap-2">
            Start 7-day free trial
          </button>
          <button className="bg-transparent border border-[#1c1a17]/20 hover:border-[#1c1a17] text-[#1c1a17] px-8 py-4 rounded font-bold text-lg transition-colors flex items-center gap-2">
            See live rooms <ArrowRight size={20} />
          </button>
        </div>
      </header>

      {/* The Room UI */}
      <section className="max-w-5xl mx-auto px-6 pb-24">
        <div className="bg-[#1c1a17] rounded-xl p-4 md:p-8 text-white shadow-2xl overflow-hidden">
          <div className="flex justify-between items-center mb-8 border-b border-white/10 pb-6">
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 bg-red-500 rounded-full animate-pulse"></div>
              <span className="font-bold tracking-wide">LIVE SPRINT ROOM</span>
            </div>
            <div className="flex flex-col items-end">
              <div className="font-serif text-4xl font-bold text-[#fdf9f3]">74:12</div>
              <div className="text-white/60 text-sm font-medium uppercase tracking-widest">Focus Phase</div>
            </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Participant 1 */}
            <div className="relative aspect-video bg-[#2a2723] rounded-lg overflow-hidden border border-white/5 flex items-center justify-center">
              <div className="absolute top-3 left-3 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded text-xs font-medium flex items-center gap-2">
                Sarah J.
              </div>
              <div className="absolute top-3 right-3 bg-red-500/80 p-1.5 rounded-full text-white">
                <MicOff size={14} />
              </div>
              <div className="absolute bottom-3 left-3 right-3 bg-black/60 backdrop-blur-md px-3 py-2 rounded text-sm text-white/90 truncate border border-white/10">
                Drafting Q3 launch copy
              </div>
              <div className="w-20 h-20 rounded-full bg-[#3f3b35] flex items-center justify-center text-2xl font-serif text-white/50">SJ</div>
            </div>

            {/* Participant 2 */}
            <div className="relative aspect-video bg-[#2a2723] rounded-lg overflow-hidden border border-white/5 flex items-center justify-center">
              <div className="absolute top-3 left-3 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded text-xs font-medium flex items-center gap-2">
                Marcus T.
              </div>
              <div className="absolute top-3 right-3 bg-red-500/80 p-1.5 rounded-full text-white">
                <MicOff size={14} />
              </div>
              <div className="absolute bottom-3 left-3 right-3 bg-black/60 backdrop-blur-md px-3 py-2 rounded text-sm text-white/90 truncate border border-white/10">
                Fixing layout bugs in dashboard
              </div>
              <div className="w-20 h-20 rounded-full bg-[#3f3b35] flex items-center justify-center text-2xl font-serif text-white/50">MT</div>
            </div>

            {/* Participant 3 (You) */}
            <div className="relative aspect-video bg-[#3a352f] rounded-lg overflow-hidden border border-[#d94824]/30 flex items-center justify-center">
              <div className="absolute top-3 left-3 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded text-xs font-medium flex items-center gap-2 text-[#d94824]">
                You
              </div>
              <div className="absolute top-3 right-3 bg-red-500/80 p-1.5 rounded-full text-white">
                <MicOff size={14} />
              </div>
              <div className="absolute bottom-3 left-3 right-3 bg-black/60 backdrop-blur-md px-3 py-2 rounded text-sm text-white/90 truncate border border-white/10">
                Writing chapter 4
              </div>
              <div className="w-20 h-20 rounded-full bg-[#4a443c] flex items-center justify-center text-2xl font-serif text-white/50">ME</div>
            </div>
          </div>
          
          <div className="mt-6 flex justify-center gap-4">
            <button className="bg-white/10 hover:bg-white/20 text-white p-3 rounded-full transition-colors">
              <MicOff size={20} />
            </button>
            <button className="bg-white/10 hover:bg-white/20 text-white p-3 rounded-full transition-colors">
              <Video size={20} />
            </button>
            <button className="bg-red-500/20 hover:bg-red-500/40 text-red-400 font-bold px-6 py-2 rounded-full transition-colors">
              Leave Room
            </button>
          </div>
        </div>
      </section>

      {/* The Problem */}
      <section className="py-24 border-t border-[#1c1a17]/10">
        <div className="max-w-3xl mx-auto px-6">
          <h2 className="font-serif text-4xl md:text-5xl font-bold mb-8">You are a team of one.</h2>
          <div className="space-y-6 text-xl text-[#1c1a17]/80 leading-relaxed">
            <p>Nobody sees your hours. Nobody pushes you to start. Nobody knows whether you executed.</p>
            <p>So most days, quietly, you didn't.</p>
            <p>The flexibility of working for yourself is a trap if you lack the structure to actually do the work. Hidden work fails quietly. Visible work compounds publicly.</p>
          </div>
        </div>
      </section>

      {/* Three Value Points */}
      <section id="how" className="py-24 border-t border-[#1c1a17]/10 bg-white/50">
        <div className="max-w-5xl mx-auto px-6 grid md:grid-cols-3 gap-12">
          <div>
            <div className="w-12 h-12 bg-[#d94824]/10 text-[#d94824] rounded flex items-center justify-center mb-6">
              <Video size={24} />
            </div>
            <h3 className="font-serif text-2xl font-bold mb-4">A live room, on demand.</h3>
            <p className="text-[#1c1a17]/70 leading-relaxed">Drop in solo, 1:1, or a group of six. Whenever you need to focus, there's a room waiting for you.</p>
          </div>
          <div>
            <div className="w-12 h-12 bg-[#d94824]/10 text-[#d94824] rounded flex items-center justify-center mb-6">
              <MicOff size={24} />
            </div>
            <h3 className="font-serif text-2xl font-bold mb-4">Mics muted for 75 minutes.</h3>
            <p className="text-[#1c1a17]/70 leading-relaxed">Cameras on. No small talk. You execute. The presence of others keeps you anchored to the task.</p>
          </div>
          <div>
            <div className="w-12 h-12 bg-[#d94824]/10 text-[#d94824] rounded flex items-center justify-center mb-6">
              <Clock size={24} />
            </div>
            <h3 className="font-serif text-2xl font-bold mb-4">15 minutes back.</h3>
            <p className="text-[#1c1a17]/70 leading-relaxed">Talk shop, recharge, then execute again. A built-in break to reset your brain before the next sprint.</p>
          </div>
        </div>
      </section>

      {/* The Pillars */}
      <section className="py-24 border-t border-[#1c1a17]/10">
        <div className="max-w-4xl mx-auto px-6">
          <h2 className="font-serif text-4xl md:text-5xl font-bold mb-16">Why this works.</h2>
          
          <div className="space-y-16">
            <div className="pl-6 md:pl-12 border-l-4 border-[#d94824]">
              <h3 className="text-sm font-bold tracking-widest uppercase text-[#d94824] mb-2">01. Community</h3>
              <p className="font-serif text-3xl font-bold mb-4">"You are not the only one doing this."</p>
              <p className="text-xl text-[#1c1a17]/70">Seeing other people working hard normalizes the effort. It's contagious.</p>
            </div>
            
            <div className="pl-6 md:pl-12 border-l-4 border-[#1c1a17]">
              <h3 className="text-sm font-bold tracking-widest uppercase text-[#1c1a17]/50 mb-2">02. Collaborative Accountability</h3>
              <p className="font-serif text-3xl font-bold mb-4">"You don't drift in a room. You don't lie to a room. You don't grind alone."</p>
              <p className="text-xl text-[#1c1a17]/70">Social pressure, applied correctly, is a superpower. It keeps you from checking out.</p>
            </div>

            <div className="pl-6 md:pl-12 border-l-4 border-[#1c1a17]">
              <h3 className="text-sm font-bold tracking-widest uppercase text-[#1c1a17]/50 mb-2">03. Transparent Execution</h3>
              <p className="font-serif text-3xl font-bold mb-4">"Hidden work fails quietly. Visible work compounds publicly."</p>
              <p className="text-xl text-[#1c1a17]/70">When you declare what you're working on to the room, you are infinitely more likely to finish it.</p>
            </div>
          </div>
        </div>
      </section>

      {/* The Method */}
      <section id="method" className="py-24 border-t border-[#1c1a17]/10 bg-[#1c1a17] text-[#fdf9f3]">
        <div className="max-w-3xl mx-auto px-6">
          <h2 className="font-serif text-4xl md:text-5xl font-bold mb-8">The 90-Minute Method.</h2>
          <div className="space-y-6 text-xl text-white/80 leading-relaxed mb-12">
            <p>Start with two 90-minute sprints a day. Build to six.</p>
            <p>The 90-minute cycle is your brain's natural basic rest-activity cycle. We don't fight biology, we ride it.</p>
            <p>75 minutes of single-tasking focus with mic muted. 15 minutes to recover. Repeat.</p>
          </div>
          
          <div className="flex flex-col md:flex-row gap-4 border border-white/20 rounded p-6">
            <div className="flex-1 border-b md:border-b-0 md:border-r border-white/20 pb-4 md:pb-0 md:pr-4">
              <div className="text-3xl font-serif font-bold text-[#d94824] mb-2">75 min</div>
              <div className="font-bold uppercase tracking-widest text-sm mb-2">Deep Focus</div>
              <p className="text-sm text-white/60">Mics off, heads down. No distractions.</p>
            </div>
            <div className="flex-1 pt-4 md:pt-0 md:pl-4">
              <div className="text-3xl font-serif font-bold text-white mb-2">15 min</div>
              <div className="font-bold uppercase tracking-widest text-sm mb-2">Recover</div>
              <p className="text-sm text-white/60">Mics on, chat, stretch, get water.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-24 border-t border-[#1c1a17]/10">
        <div className="max-w-4xl mx-auto px-6 flex flex-col md:flex-row gap-16 items-start">
          <div className="flex-1">
            <h2 className="font-serif text-4xl md:text-5xl font-bold mb-6">Simple pricing.</h2>
            <p className="text-xl text-[#1c1a17]/70 mb-8">No tiers. No artificial limits. Just the environment you need to get things done.</p>
            
            <div className="space-y-4 mb-8">
              <div className="flex items-center gap-3">
                <Check className="text-[#d94824]" size={20} />
                <span className="font-medium">Unlimited live rooms</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="text-[#d94824]" size={20} />
                <span className="font-medium">1:1 and group sessions (up to 6)</span>
              </div>
              <div className="flex items-center gap-3">
                <Check className="text-[#d94824]" size={20} />
                <span className="font-medium">Progress tracking & accountability</span>
              </div>
            </div>
          </div>
          
          <div className="w-full md:w-[400px] border-2 border-[#1c1a17] p-8 rounded bg-white">
            <div className="flex justify-between items-baseline mb-2">
              <h3 className="font-serif text-2xl font-bold">Annual</h3>
              <div className="text-[#d94824] font-bold text-sm bg-[#d94824]/10 px-2 py-1 rounded">Save $145</div>
            </div>
            <div className="mb-6">
              <span className="font-serif text-5xl font-bold">$275</span>
              <span className="text-[#1c1a17]/50 font-medium">/year</span>
            </div>
            <p className="text-sm text-[#1c1a17]/70 mb-8">Or pay monthly at $35/month. Volume/team pricing available.</p>
            <button className="w-full bg-[#1c1a17] hover:bg-black text-white py-4 rounded font-bold text-lg transition-colors mb-4">
              Start 7-day free trial
            </button>
            <p className="text-xs text-center text-[#1c1a17]/50 font-medium">No card required to start. Cancel anytime.</p>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-32 bg-[#d94824] text-white text-center px-6">
        <div className="max-w-3xl mx-auto">
          <h2 className="font-serif text-5xl md:text-6xl font-bold mb-8 leading-tight">
            Next week the work is on the calendar — or it is not.
          </h2>
          <p className="text-2xl font-serif italic mb-12 text-white/90">Decide now.</p>
          <button className="bg-white text-[#d94824] hover:bg-[#fdf9f3] px-10 py-5 rounded font-bold text-xl transition-colors shadow-xl">
            Start your free trial today
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 border-t border-[#1c1a17]/10 text-center px-6">
        <div className="font-serif text-2xl font-bold tracking-tight mb-6">Ultradia</div>
        <p className="text-sm text-[#1c1a17]/50 font-medium max-w-md mx-auto">
          Built for solo workers, founders, makers, writers, and students who want to execute together.
        </p>
        <div className="mt-8 flex justify-center gap-6 text-sm font-medium text-[#1c1a17]/70">
          <a href="#" className="hover:text-[#1c1a17]">Terms</a>
          <a href="#" className="hover:text-[#1c1a17]">Privacy</a>
          <a href="#" className="hover:text-[#1c1a17]">Contact</a>
        </div>
      </footer>
    </div>
  );
}
