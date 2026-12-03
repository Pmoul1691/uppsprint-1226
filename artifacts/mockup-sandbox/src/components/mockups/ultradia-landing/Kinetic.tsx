import React, { useEffect } from 'react';
import { Play, ArrowRight, Zap, Users, Timer, Activity, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import './Kinetic.css';

export function Kinetic() {
  return (
    <div className="kinetic-wrapper selection:bg-[#E1FF01] selection:text-black">
      {/* Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 border-b k-border-subtle bg-[#050505]/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded bg-[#E1FF01] flex items-center justify-center text-black font-display font-bold text-xl leading-none">
              U
            </div>
            <span className="font-display font-bold text-2xl tracking-wide">ULTRADIA</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-gray-400">
            <a href="#method" className="hover:text-white transition-colors">The Method</a>
            <a href="#rooms" className="hover:text-white transition-colors">Live Rooms</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
          </div>
          <div className="flex items-center gap-4">
            <button className="text-sm font-medium hover:text-white transition-colors">Log In</button>
            <button className="k-bg-accent px-5 py-2.5 rounded text-sm font-bold uppercase tracking-wider transition-colors hover:scale-105 active:scale-95 duration-200">
              Start Trial
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="pt-40 pb-20 px-6 relative overflow-hidden">
        {/* Abstract background elements */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[800px] h-[800px] bg-[#E1FF01]/5 rounded-full blur-[120px] pointer-events-none" />
        
        <div className="max-w-7xl mx-auto flex flex-col items-center text-center relative z-10">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border k-border-subtle k-bg-surface mb-8 k-fade-up">
            <span className="w-2 h-2 rounded-full bg-[#E1FF01] animate-pulse" />
            <span className="text-xs font-medium uppercase tracking-widest text-gray-300">14,203 sprints completed today</span>
          </div>
          
          <h1 className="text-6xl md:text-8xl lg:text-9xl font-bold leading-[0.9] tracking-tighter mb-8 k-fade-up delay-100">
            MOMENTUM <br/>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#E1FF01] to-emerald-400">
              ON DEMAND
            </span>
          </h1>
          
          <p className="max-w-2xl text-lg md:text-xl text-gray-400 mb-12 k-fade-up delay-200">
            Stop grinding. Start sprinting. Join live virtual coworking rooms built on 90-minute deep-work cycles. Get in, get focused, and get it done.
          </p>
          
          <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto k-fade-up delay-300">
            <button className="k-bg-accent text-black px-8 py-4 rounded font-display font-bold text-lg uppercase tracking-wider flex items-center justify-center gap-3 hover:scale-105 transition-transform">
              Enter a Room Now <ArrowRight size={20} />
            </button>
            <button className="px-8 py-4 rounded border k-border-subtle font-display font-bold text-lg uppercase tracking-wider flex items-center justify-center gap-3 hover:bg-white/5 transition-colors">
              <Play size={20} /> See How It Works
            </button>
          </div>
        </div>
      </section>

      {/* Kinetic Marquee */}
      <div className="py-6 border-y k-border-subtle bg-[#E1FF01] text-black overflow-hidden">
        <div className="k-marquee-container">
          <div className="k-marquee-content font-display font-bold text-4xl uppercase tracking-widest flex items-center gap-12">
            <span>Deep Work</span> <Zap size={32} />
            <span>90-Minute Sprints</span> <Zap size={32} />
            <span>Zero Distractions</span> <Zap size={32} />
            <span>Pure Momentum</span> <Zap size={32} />
            <span>Deep Work</span> <Zap size={32} />
            <span>90-Minute Sprints</span> <Zap size={32} />
            <span>Zero Distractions</span> <Zap size={32} />
            <span>Pure Momentum</span> <Zap size={32} />
          </div>
        </div>
      </div>

      {/* The Rhythm Section */}
      <section id="method" className="py-32 px-6 bg-[#030303]">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row gap-16 items-center">
            <div className="flex-1">
              <h2 className="text-4xl md:text-6xl font-bold mb-6">THE 90-MINUTE<br/>RHYTHM</h2>
              <p className="text-xl text-gray-400 mb-8">
                Human biology is wired for 90-minute cycles of focus followed by rest. We didn't invent the Ultradian Rhythm, we just built the ultimate app for it.
              </p>
              
              <div className="space-y-6">
                {[
                  { title: "Commit", desc: "Declare your intention to the room." },
                  { title: "Sprint", desc: "90 minutes of pure, uninterrupted deep work." },
                  { title: "Recover", desc: "20 minutes of forced detachment to recharge." }
                ].map((step, i) => (
                  <div key={i} className="flex gap-4 items-start">
                    <div className="w-8 h-8 rounded-full border border-[#E1FF01] flex items-center justify-center text-[#E1FF01] font-display font-bold shrink-0">
                      {i + 1}
                    </div>
                    <div>
                      <h3 className="text-xl font-bold mb-1">{step.title}</h3>
                      <p className="text-gray-400">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex-1 w-full relative">
              <div className="aspect-square rounded-2xl border k-border-subtle k-bg-surface p-8 relative overflow-hidden k-pulse-border">
                <div className="absolute inset-0 bg-gradient-to-br from-[#E1FF01]/10 to-transparent" />
                <div className="relative z-10 h-full flex flex-col justify-center items-center text-center">
                  <Timer size={64} className="text-[#E1FF01] mb-6" />
                  <div className="font-display text-8xl font-bold tracking-tighter tabular-nums">89:59</div>
                  <div className="text-xl text-[#E1FF01] uppercase tracking-widest mt-4 font-bold">Deep Work Phase</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Rooms Section */}
      <section id="rooms" className="py-32 px-6 border-t k-border-subtle">
        <div className="max-w-7xl mx-auto text-center mb-16">
          <h2 className="text-4xl md:text-6xl font-bold mb-6">NEVER WORK ALONE</h2>
          <p className="text-xl text-gray-400 max-w-2xl mx-auto">
            Tap into the collective energy of ambitious people getting things done. Silent accountability that actually works.
          </p>
        </div>

        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
          {[
            { name: "Founders Sprint", count: 142, tag: "Intense" },
            { name: "Deep Code", count: 89, tag: "Silent" },
            { name: "Writers Room", count: 215, tag: "Focused" }
          ].map((room, i) => (
            <div key={i} className="k-bg-surface border k-border-subtle rounded-xl p-6 k-hover-lift flex flex-col cursor-pointer group">
              <div className="flex justify-between items-start mb-8">
                <span className="px-3 py-1 rounded-full bg-white/5 text-xs uppercase tracking-wider font-bold">{room.tag}</span>
                <div className="flex items-center gap-2 text-[#E1FF01]">
                  <Users size={16} />
                  <span className="font-bold">{room.count}</span>
                </div>
              </div>
              <h3 className="text-2xl font-bold mb-2 group-hover:text-[#E1FF01] transition-colors">{room.name}</h3>
              <p className="text-gray-400 mb-8 flex-1">Sprint ends in 42:15</p>
              <div className="w-full py-3 rounded border k-border-subtle text-center font-bold uppercase tracking-wider group-hover:bg-[#E1FF01] group-hover:text-black group-hover:border-[#E1FF01] transition-all">
                Join Room
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-32 px-6">
        <div className="max-w-5xl mx-auto k-bg-surface border k-border-subtle rounded-2xl p-12 md:p-20 text-center relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#E1FF01]/20 via-transparent to-transparent pointer-events-none" />
          <h2 className="text-5xl md:text-7xl font-bold mb-8 relative z-10">READY TO BUILD<br/>MOMENTUM?</h2>
          <p className="text-xl text-gray-400 mb-10 max-w-2xl mx-auto relative z-10">
            Join thousands of founders and creators who have replaced hustle culture with intentional rhythm.
          </p>
          <button className="k-bg-accent text-black px-10 py-5 rounded font-display font-bold text-xl uppercase tracking-wider hover:scale-105 transition-transform relative z-10 shadow-[0_0_40px_rgba(225,255,1,0.3)]">
            Start Your Free Trial
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t k-border-subtle bg-[#030303] py-12 px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded bg-[#E1FF01] flex items-center justify-center text-black font-display font-bold text-sm leading-none">
              U
            </div>
            <span className="font-display font-bold text-xl tracking-wide">ULTRADIA</span>
          </div>
          <div className="flex gap-8 text-sm text-gray-500 font-medium">
            <a href="#" className="hover:text-white transition-colors">Twitter</a>
            <a href="#" className="hover:text-white transition-colors">Manifesto</a>
            <a href="#" className="hover:text-white transition-colors">Privacy</a>
            <a href="#" className="hover:text-white transition-colors">Terms</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
