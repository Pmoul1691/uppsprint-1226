import React from 'react';
import { MicOff, Video, Clock, Users, ChevronRight, Play } from 'lucide-react';
import './FocusDark.css';

const Navbar = () => (
  <nav className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between px-8 py-6 glass-panel border-b-0 border-t-0 border-l-0 border-r-0">
    <div className="text-off-white font-instrument text-3xl italic tracking-tight">Ultradia</div>
    <div className="hidden md:flex items-center gap-8 text-sm font-inter text-zinc-400">
      <a href="#method" className="hover:text-white transition-colors">The Method</a>
      <a href="#pillars" className="hover:text-white transition-colors">Philosophy</a>
      <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
    </div>
    <div className="flex items-center gap-6 text-sm font-inter">
      <a href="#" className="text-zinc-400 hover:text-white transition-colors">Sign in</a>
      <button className="bg-white text-black px-5 py-2.5 rounded-full font-medium hover:bg-zinc-200 transition-colors">
        Start free trial
      </button>
    </div>
  </nav>
);

const ParticipantTile = ({ name, task, isSpeaking = false, imageUrl = "" }) => (
  <div className="relative rounded-xl overflow-hidden aspect-[4/3] bg-zinc-900 border border-zinc-800">
    {imageUrl ? (
      <img src={imageUrl} alt={name} className="w-full h-full object-cover opacity-80" />
    ) : (
      <div className="w-full h-full bg-gradient-to-b from-zinc-800 to-zinc-900" />
    )}
    <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-md px-2 py-1 rounded text-xs font-inter text-zinc-300 flex items-center gap-1.5">
      <MicOff size={12} className="text-red-400" />
      {name}
    </div>
    <div className="absolute bottom-3 left-3 right-3">
      <div className="bg-black/60 backdrop-blur-md px-3 py-2 rounded-lg text-sm font-inter text-zinc-200 border border-white/5 truncate">
        {task}
      </div>
    </div>
  </div>
);

const SprintRoom = () => (
  <div className="w-full max-w-5xl mx-auto mt-24 glass-panel p-6 rounded-3xl glow-amber relative">
    <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-zinc-950 border border-white/10 px-6 py-3 rounded-full flex items-center gap-3 z-10 shadow-2xl">
      <div className="w-2 h-2 rounded-full bg-amber-500 animate-slow-pulse" />
      <span className="font-instrument text-2xl text-white tracking-wide">74:12</span>
      <span className="text-zinc-500 font-inter text-sm uppercase tracking-widest ml-2">Focus</span>
    </div>
    
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
      <ParticipantTile name="Sarah J." task="Drafting Q3 strategy memo" />
      <ParticipantTile name="Marcus T." task="Fixing auth edge cases" />
      <ParticipantTile name="Elena R." task="Chapter 4 revisions" />
      <ParticipantTile name="David K." task="Financial modeling" />
      <ParticipantTile name="You" task="Designing the landing page" />
      <div className="relative rounded-xl overflow-hidden aspect-[4/3] border border-dashed border-zinc-800 flex flex-col items-center justify-center text-zinc-600 hover:bg-zinc-900/50 transition-colors cursor-pointer">
        <Users size={24} className="mb-2" />
        <span className="font-inter text-sm">Waiting for match...</span>
      </div>
    </div>
    
    <div className="flex justify-center mt-6 gap-4">
      <button className="bg-zinc-900 border border-zinc-800 text-white w-12 h-12 rounded-full flex items-center justify-center hover:bg-zinc-800 transition-colors">
        <MicOff size={20} className="text-red-400" />
      </button>
      <button className="bg-zinc-900 border border-zinc-800 text-white w-12 h-12 rounded-full flex items-center justify-center hover:bg-zinc-800 transition-colors">
        <Video size={20} />
      </button>
      <button className="bg-red-500/10 text-red-500 border border-red-500/20 px-6 h-12 rounded-full font-inter text-sm font-medium hover:bg-red-500/20 transition-colors">
        Leave
      </button>
    </div>
  </div>
);

export function FocusDark() {
  return (
    <div className="min-h-screen bg-near-black text-zinc-400 font-inter selection:bg-amber-900 selection:text-white">
      <div className="grain-overlay" />
      <Navbar />
      
      {/* Hero Section */}
      <section className="pt-48 pb-32 px-8 relative overflow-hidden flex flex-col items-center text-center">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-amber-500/5 blur-[120px] rounded-full pointer-events-none" />
        
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/10 bg-white/5 text-xs font-medium uppercase tracking-widest text-zinc-300 mb-8">
          <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
          Live virtual coworking
        </div>
        
        <h1 className="font-instrument text-6xl md:text-8xl text-white mb-8 max-w-4xl leading-[1.1] text-glow">
          Never work alone <span className="text-zinc-500 italic">again.</span>
        </h1>
        
        <p className="text-xl md:text-2xl text-zinc-400 max-w-2xl mb-12 font-light leading-relaxed">
          Drop into a live focus room. Cameras on, mics muted. Quiet company and real accountability for those who build.
        </p>
        
        <div className="flex flex-col sm:flex-row items-center gap-4 z-10">
          <button className="bg-white text-black px-8 py-4 rounded-full font-medium hover:bg-zinc-200 transition-all flex items-center gap-2 text-lg">
            Start 7-day free trial <ChevronRight size={20} />
          </button>
          <button className="bg-zinc-900 border border-zinc-800 text-white px-8 py-4 rounded-full font-medium hover:bg-zinc-800 transition-all flex items-center gap-2 text-lg">
            <Play size={18} /> See live rooms
          </button>
        </div>
        
        <SprintRoom />
      </section>

      {/* Value Points */}
      <section className="py-32 px-8 border-t border-white/5 bg-gradient-to-b from-transparent to-zinc-950/50">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-16">
          <div>
            <div className="text-white font-instrument text-3xl mb-4">A live room, on demand.</div>
            <p className="text-zinc-500 leading-relaxed">Drop in solo, 1:1, or a group of six. Whenever you are ready to execute, someone is there.</p>
          </div>
          <div>
            <div className="text-white font-instrument text-3xl mb-4">Mics muted for 75 min.</div>
            <p className="text-zinc-500 leading-relaxed">Cameras on. No small talk. Just the quiet hum of collective focus. You state your task, then you execute.</p>
          </div>
          <div>
            <div className="text-white font-instrument text-3xl mb-4">15 minutes back.</div>
            <p className="text-zinc-500 leading-relaxed">The sprint ends. Talk shop, recharge, grab coffee, then dive back in. The perfect rhythm.</p>
          </div>
        </div>
      </section>

      {/* The Problem */}
      <section className="py-40 px-8 bg-black relative">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="font-instrument text-5xl md:text-7xl text-white mb-10 leading-tight">
            Working alone is the loneliest way to do your best work.
          </h2>
          <p className="text-xl md:text-2xl text-zinc-400 font-light leading-relaxed max-w-3xl mx-auto">
            You are a team of one. Nobody sees your hours. Nobody pushes you to start. Nobody knows whether you executed — so most days, quietly, you didn't.
          </p>
        </div>
      </section>

      {/* Pillars */}
      <section id="pillars" className="py-32 px-8">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-24 items-center">
            <div className="space-y-16">
              <div>
                <div className="text-amber-500 text-sm font-bold tracking-widest uppercase mb-4">01 · Community</div>
                <h3 className="font-instrument text-4xl text-white mb-4">You are not the only one doing this.</h3>
                <p className="text-lg text-zinc-500">The isolation of deep work is a myth. Join a network of founders, makers, and writers pushing forward together.</p>
              </div>
              <div>
                <div className="text-amber-500 text-sm font-bold tracking-widest uppercase mb-4">02 · Accountability</div>
                <h3 className="font-instrument text-4xl text-white mb-4">You don't lie to a room.</h3>
                <p className="text-lg text-zinc-500">You don't drift when others are watching. You don't scroll when the timer is ticking. You don't grind alone.</p>
              </div>
              <div>
                <div className="text-amber-500 text-sm font-bold tracking-widest uppercase mb-4">03 · Execution</div>
                <h3 className="font-instrument text-4xl text-white mb-4">Visible work compounds.</h3>
                <p className="text-lg text-zinc-500">Hidden work fails quietly. When you declare your intention to a room, execution becomes the only option.</p>
              </div>
            </div>
            
            <div className="relative">
               <div className="aspect-[3/4] bg-zinc-900 rounded-3xl overflow-hidden border border-zinc-800 p-8 flex flex-col justify-between glass-panel glow-amber">
                 <div className="flex justify-between items-start">
                   <div className="text-white font-instrument text-3xl">Daily execution</div>
                   <Clock className="text-amber-500" />
                 </div>
                 <div className="space-y-4">
                   {[1, 2, 3, 4, 5].map((i) => (
                     <div key={i} className={`h-12 rounded-lg border ${i <= 3 ? 'border-amber-500/30 bg-amber-500/10' : 'border-zinc-800 bg-zinc-950'} flex items-center px-4`}>
                       <div className={`w-2 h-2 rounded-full ${i <= 3 ? 'bg-amber-500' : 'bg-zinc-800'} mr-4`} />
                       <div className={`h-2 rounded-full ${i <= 3 ? 'bg-amber-500/50 w-2/3' : 'bg-zinc-800 w-1/3'}`} />
                     </div>
                   ))}
                 </div>
               </div>
            </div>
          </div>
        </div>
      </section>

      {/* The Method */}
      <section id="method" className="py-40 px-8 border-y border-white/5 bg-zinc-950/30 text-center relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-32 bg-gradient-to-b from-transparent to-amber-500/50" />
        
        <div className="max-w-4xl mx-auto">
          <h2 className="font-instrument text-5xl md:text-6xl text-white mb-8">The Ultradian Rhythm</h2>
          <p className="text-xl text-zinc-400 leading-relaxed mb-16 max-w-2xl mx-auto">
            Your brain naturally cycles through 90-minute peaks of focus. We built the platform to match it. Start with two sprints a day. Build to six.
          </p>
          
          <div className="flex flex-col md:flex-row items-center justify-center gap-8 text-left">
            <div className="bg-zinc-900/50 border border-zinc-800 p-8 rounded-2xl w-full max-w-xs">
              <div className="text-4xl font-instrument text-white mb-2">75<span className="text-2xl text-zinc-500">m</span></div>
              <div className="text-zinc-400 font-medium mb-1">Deep Focus</div>
              <div className="text-sm text-zinc-500">Mics muted. Single task.</div>
            </div>
            
            <div className="text-zinc-600 hidden md:block">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
            </div>
            
            <div className="bg-zinc-900/50 border border-zinc-800 p-8 rounded-2xl w-full max-w-xs">
              <div className="text-4xl font-instrument text-white mb-2">15<span className="text-2xl text-zinc-500">m</span></div>
              <div className="text-zinc-400 font-medium mb-1">Recovery</div>
              <div className="text-sm text-zinc-500">Talk shop. Reset.</div>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-40 px-8">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="font-instrument text-5xl text-white mb-16">Membership</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-3xl mx-auto text-left">
            <div className="bg-zinc-900/40 border border-zinc-800 p-10 rounded-3xl">
              <div className="text-xl text-white mb-2 font-medium">Monthly</div>
              <div className="flex items-baseline gap-2 mb-8">
                <span className="font-instrument text-5xl text-white">$35</span>
                <span className="text-zinc-500">/mo</span>
              </div>
              <ul className="space-y-4 mb-10 text-zinc-400">
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-white/30"/> Unlimited live rooms</li>
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-white/30"/> Accountability network</li>
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-white/30"/> Analytics & execution history</li>
              </ul>
              <button className="w-full bg-zinc-800 text-white py-4 rounded-xl font-medium hover:bg-zinc-700 transition-colors">
                Start monthly
              </button>
            </div>
            
            <div className="bg-white p-10 rounded-3xl relative overflow-hidden text-black">
              <div className="absolute top-0 right-0 bg-amber-500 text-black text-xs font-bold uppercase tracking-widest px-4 py-2 rounded-bl-xl">
                Save $145
              </div>
              <div className="text-xl font-medium mb-2">Annual</div>
              <div className="flex items-baseline gap-2 mb-8">
                <span className="font-instrument text-5xl">$275</span>
                <span className="text-zinc-500">/yr</span>
              </div>
              <ul className="space-y-4 mb-10 text-zinc-600">
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-black/30"/> Unlimited live rooms</li>
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-black/30"/> Accountability network</li>
                <li className="flex items-center gap-3"><div className="w-1.5 h-1.5 rounded-full bg-black/30"/> Analytics & execution history</li>
              </ul>
              <button className="w-full bg-black text-white py-4 rounded-xl font-medium hover:bg-zinc-900 transition-colors">
                Start annual
              </button>
            </div>
          </div>
          
          <p className="mt-8 text-sm text-zinc-500">
            7-day free trial. No card required to start. Cancel anytime. <br className="hidden sm:block" /> Volume & team pricing available.
          </p>
        </div>
      </section>

      {/* CTA */}
      <section className="py-40 px-8 bg-zinc-950 border-t border-white/5 text-center relative overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[300px] bg-amber-500/10 blur-[100px] rounded-full pointer-events-none" />
        
        <div className="max-w-3xl mx-auto relative z-10">
          <h2 className="font-instrument text-5xl md:text-7xl text-white mb-8 text-glow">
            Next week the work is on the calendar — <span className="text-zinc-500 italic">or it is not.</span>
          </h2>
          <p className="text-xl text-zinc-400 mb-12">Decide now.</p>
          
          <button className="bg-white text-black px-10 py-5 rounded-full font-medium hover:bg-zinc-200 transition-all text-lg shadow-[0_0_40px_rgba(255,255,255,0.3)]">
            Start your 7-day free trial
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 px-8 border-t border-white/5 bg-black flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="text-off-white font-instrument text-2xl italic tracking-tight">Ultradia</div>
        <div className="flex gap-8 text-sm text-zinc-500">
          <a href="#" className="hover:text-white transition-colors">Terms</a>
          <a href="#" className="hover:text-white transition-colors">Privacy</a>
          <a href="#" className="hover:text-white transition-colors">Contact</a>
        </div>
      </footer>
    </div>
  );
}
