import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ArrowRight, Activity, Users, Clock, Zap, Target } from "lucide-react";
import "./Electric.css";

export function Electric() {
  const [mounted, setMounted] = useState(false);
  
  useEffect(() => {
    setMounted(true);
    const id = "electric-fonts";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;700;900&family=Space+Mono:ital,wght@0,400;0,700;1,400&display=swap";
      document.head.appendChild(link);
    }
  }, []);

  return (
    <div className="electric-theme min-h-screen overflow-x-hidden relative bg-[#070b14] text-white selection:bg-cyan-500/30 selection:text-cyan-200">
      
      {/* Background ambient glow */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-blue-600/25 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-purple-600/25 blur-[120px]" />
      </div>

      {/* Grid overlay */}
      <div className="pointer-events-none fixed inset-0 z-0 electric-grid opacity-30" />

      {/* Nav */}
      <nav className="fixed top-0 w-full z-50 border-b border-blue-500/10 bg-black/50 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-cyan-400" />
            <span className="font-bold text-xl tracking-tight text-white">Ultradia</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-gray-300">
            <a href="#method" className="hover:text-cyan-400 transition-colors">The Method</a>
            <a href="#rooms" className="hover:text-cyan-400 transition-colors">Live Rooms</a>
            <a href="#pricing" className="hover:text-cyan-400 transition-colors">Pricing</a>
          </div>
          <div className="flex items-center gap-4">
            <button className="text-sm font-medium text-gray-300 hover:text-white transition-colors hidden sm:block">Log in</button>
            <Button className="bg-blue-600 hover:bg-blue-500 text-white border-0 electric-glow rounded-full px-6 text-sm h-9">
              Start Free Trial
            </Button>
          </div>
        </div>
      </nav>

      <main className="relative z-10 pt-24">
        
        {/* Hero */}
        <section className="relative px-6 pt-20 pb-32 max-w-7xl mx-auto text-center">
          <div className={`transition-all duration-1000 transform ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-10 opacity-0'}`}>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full electric-border bg-blue-900/20 text-cyan-400 text-xs font-mono mb-8">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
              SYSTEM ONLINE
            </div>
            
            <h1 className="text-5xl md:text-7xl lg:text-8xl font-black mb-6 leading-tight tracking-tighter">
              Flow state on <br />
              <span className="electric-gradient-text">demand.</span>
            </h1>
            
            <p className="text-lg md:text-xl text-gray-400 max-w-2xl mx-auto mb-10 leading-relaxed font-light">
              Join live virtual coworking rooms built on 90-minute ultradian rhythms. 
              Find your momentum, lock in with ambitious peers, and do the best work of your life.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Button size="lg" className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold rounded-full px-8 h-14 text-base w-full sm:w-auto electric-glow shadow-[0_0_30px_rgba(6,182,212,0.3)]">
                Enter the Void <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
              <Button size="lg" variant="outline" className="border-blue-500/30 text-white hover:bg-blue-500/10 rounded-full px-8 h-14 text-base w-full sm:w-auto bg-transparent">
                View Live Rooms
              </Button>
            </div>
            
            <div className="mt-16 relative max-w-4xl mx-auto rounded-2xl overflow-hidden border border-blue-500/20 p-2 bg-black/40 backdrop-blur-sm">
              <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent z-10" />
              <img 
                src="/__mockup/images/electric-hero.png" 
                alt="Electric Interface" 
                className="w-full h-auto rounded-xl object-cover"
              />
            </div>
          </div>
        </section>

        {/* Value Prop */}
        <section id="method" className="py-24 px-6 border-y border-blue-500/10 bg-black/40 backdrop-blur-lg">
          <div className="max-w-7xl mx-auto">
            <div className="mb-16 md:mb-24 md:flex items-end justify-between">
              <div className="max-w-2xl">
                <h2 className="text-3xl md:text-5xl font-bold mb-6">The 90-Minute Rhythm</h2>
                <p className="text-gray-400 text-lg">Your brain operates on natural peaks and troughs. Hustle culture ignores this. We weaponize it. 90 minutes of pure focus, followed by deep recovery.</p>
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                { icon: Clock, title: "Ultradian Cycles", desc: "Work in alignment with your natural biological rhythms. 90 minutes of intense focus." },
                { icon: Users, title: "Live Accountability", desc: "Join silent video rooms with other operators. Feel the collective momentum." },
                { icon: Activity, title: "Flow Analytics", desc: "Track your deep work hours, identify your peak focus times, and optimize your schedule." }
              ].map((item, i) => (
                <div key={i} className="electric-card p-8 rounded-2xl">
                  <div className="w-12 h-12 rounded-xl bg-blue-900/30 border border-blue-500/30 flex items-center justify-center mb-6 text-cyan-400">
                    <item.icon className="w-6 h-6" />
                  </div>
                  <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                  <p className="text-gray-400 text-sm leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Feature Split */}
        <section className="py-32 px-6">
          <div className="max-w-7xl mx-auto">
            <div className="grid lg:grid-cols-2 gap-16 items-center">
              <div>
                <h2 className="text-3xl md:text-5xl font-bold mb-6">Lock in. Block out the noise.</h2>
                <p className="text-gray-400 text-lg mb-8 leading-relaxed">
                  Our rooms are designed for one thing: pure, uninterrupted focus. No chat, no notifications, no distractions. Just you, your goals, and the quiet energy of others doing the same.
                </p>
                <ul className="space-y-4 mb-10">
                  {[
                    "Strict 90-minute synchronized sprints",
                    "Mandatory camera-on for accountability",
                    "Integrated task declaration",
                    "Post-sprint recovery protocols"
                  ].map((text, i) => (
                    <li key={i} className="flex items-center gap-3 text-gray-300">
                      <Target className="w-5 h-5 text-purple-400" />
                      <span>{text}</span>
                    </li>
                  ))}
                </ul>
                <Button className="bg-purple-600 hover:bg-purple-500 text-white rounded-full px-8 h-12">
                  Explore Features
                </Button>
              </div>
              <div className="relative">
                <div className="absolute inset-0 bg-purple-500/20 blur-[100px] rounded-full" />
                <div className="relative rounded-2xl border border-purple-500/30 overflow-hidden bg-black p-2">
                   <img 
                    src="/__mockup/images/electric-focus.png" 
                    alt="Focus Timer" 
                    className="w-full aspect-square object-cover rounded-xl border border-purple-500/10"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-32 px-6 relative overflow-hidden">
          <div className="absolute inset-0 bg-blue-900/20" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-cyan-500/10 blur-[120px] rounded-full pointer-events-none" />
          
          <div className="max-w-4xl mx-auto text-center relative z-10">
            <h2 className="text-4xl md:text-6xl font-black mb-8">Ready to feel electric?</h2>
            <p className="text-xl text-gray-300 mb-10 font-light">Join thousands of founders, creators, and operators who have found their momentum.</p>
            <Button size="lg" className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold rounded-full px-10 h-16 text-lg electric-glow">
              Start Your Free Trial
            </Button>
            <p className="mt-6 text-sm text-gray-500 mono">No credit card required. Cancel anytime.</p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-blue-500/10 bg-black relative z-10 py-12 px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-cyan-400" />
            <span className="font-bold text-lg text-white">Ultradia</span>
          </div>
          <div className="flex gap-6 text-sm text-gray-500">
            <a href="#" className="hover:text-cyan-400">Terms</a>
            <a href="#" className="hover:text-cyan-400">Privacy</a>
            <a href="#" className="hover:text-cyan-400">Contact</a>
          </div>
          <div className="text-gray-600 text-sm">
            © 2024 Ultradia Inc.
          </div>
        </div>
      </footer>
    </div>
  );
}
