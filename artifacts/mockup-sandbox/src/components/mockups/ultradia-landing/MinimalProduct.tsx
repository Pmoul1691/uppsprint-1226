import React, { useEffect, useState } from "react";
import { MicOff, Video, Clock, Users, ArrowRight, Check, Play } from "lucide-react";

export function MinimalProduct() {
  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#1D1D1F] font-sans selection:bg-blue-200">
      <style dangerouslySetInnerHTML={{__html: `
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');
        
        .font-apple {
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }
        
        .hero-headline {
          letter-spacing: -0.04em;
          line-height: 1.05;
        }

        .section-headline {
          letter-spacing: -0.03em;
          line-height: 1.1;
        }
        
        .glass-panel {
          background: rgba(255, 255, 255, 0.7);
          backdrop-filter: blur(20px);
          -webkit-backdrop-filter: blur(20px);
          border: 1px solid rgba(0, 0, 0, 0.05);
        }

        .hardware-shadow {
          box-shadow: 0 20px 40px -10px rgba(0,0,0,0.08), 0 0 1px rgba(0,0,0,0.1);
        }
      `}} />

      {/* Navigation */}
      <nav className="fixed top-0 w-full z-50 glass-panel">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between text-sm font-medium">
          <div className="flex items-center gap-8">
            <a href="#" className="text-lg font-semibold tracking-tight">Ultradia</a>
            <div className="hidden md:flex gap-6 text-gray-500">
              <a href="#method" className="hover:text-black transition-colors">Method</a>
              <a href="#pillars" className="hover:text-black transition-colors">Pillars</a>
              <a href="#pricing" className="hover:text-black transition-colors">Pricing</a>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <a href="#" className="text-gray-500 hover:text-black transition-colors hidden sm:block">Sign in</a>
            <button className="bg-black text-white px-4 py-1.5 rounded-full hover:bg-gray-800 transition-colors">
              Start free trial
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="pt-40 pb-20 px-6 overflow-hidden flex flex-col items-center text-center font-apple">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 text-blue-600 text-xs font-semibold uppercase tracking-widest mb-8">
          <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
          Live virtual coworking
        </div>
        
        <h1 className="text-6xl md:text-8xl font-semibold hero-headline max-w-4xl mx-auto mb-6 text-balance">
          Never work alone.
        </h1>
        
        <p className="text-xl md:text-2xl text-gray-500 max-w-2xl mx-auto mb-10 font-light leading-relaxed">
          Virtual coworking. Collaborative accountability. Transparent execution. 
          Drop into a live room and do your best work.
        </p>
        
        <div className="flex flex-col sm:flex-row gap-4 mb-24">
          <button className="bg-[#0071E3] text-white px-8 py-4 rounded-full text-lg font-medium hover:bg-blue-600 transition-colors">
            Start 7-day free trial
          </button>
          <button className="text-[#0071E3] px-8 py-4 rounded-full text-lg font-medium hover:bg-blue-50 transition-colors flex items-center justify-center gap-2">
            See live rooms <ArrowRight size={18} />
          </button>
        </div>

        {/* The Device: Live Sprint Room Mockup */}
        <div className="w-full max-w-5xl mx-auto relative group">
          <div className="absolute inset-0 bg-gradient-to-b from-blue-500/10 to-transparent blur-3xl -z-10 rounded-[3rem]"></div>
          <div className="bg-[#1C1C1E] rounded-[2rem] p-3 shadow-2xl hardware-shadow border border-gray-200/20 overflow-hidden transform transition-transform duration-700 hover:scale-[1.01]">
            <div className="bg-[#000000] rounded-[1.5rem] overflow-hidden flex flex-col relative aspect-[16/10]">
              
              {/* Header Bar */}
              <div className="absolute top-0 w-full p-6 flex justify-between items-start z-20 bg-gradient-to-b from-black/60 to-transparent">
                <div className="flex items-center gap-3">
                  <div className="bg-white/10 backdrop-blur px-3 py-1.5 rounded-full text-white text-sm font-medium flex items-center gap-2">
                    <div className="w-2 h-2 bg-red-500 rounded-full"></div>
                    Recording disabled
                  </div>
                </div>
                <div className="text-white text-center">
                  <div className="text-5xl font-light tracking-tighter tabular-nums">74:12</div>
                  <div className="text-sm font-medium text-white/60 tracking-widest uppercase mt-1">Deep Focus</div>
                </div>
                <div className="flex gap-2">
                  <div className="w-10 h-10 rounded-full bg-white/10 backdrop-blur flex items-center justify-center text-white">
                    <Users size={18} />
                  </div>
                </div>
              </div>

              {/* Grid */}
              <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-1 p-1 mt-20">
                {/* Person 1 */}
                <div className="relative rounded-2xl overflow-hidden bg-gray-900">
                  <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=800&q=80" alt="Sarah" className="w-full h-full object-cover opacity-80 mix-blend-luminosity hover:mix-blend-normal transition-all duration-700" />
                  <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end">
                    <div>
                      <div className="text-white font-medium">Sarah Jenkins</div>
                      <div className="text-white/70 text-sm">Finishing Q3 Report</div>
                    </div>
                    <div className="bg-red-500/20 backdrop-blur p-2 rounded-full text-red-500">
                      <MicOff size={16} />
                    </div>
                  </div>
                </div>
                {/* Person 2 */}
                <div className="relative rounded-2xl overflow-hidden bg-gray-900">
                  <img src="https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=800&q=80" alt="Marcus" className="w-full h-full object-cover opacity-80 mix-blend-luminosity hover:mix-blend-normal transition-all duration-700" />
                  <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end">
                    <div>
                      <div className="text-white font-medium">Marcus Chen</div>
                      <div className="text-white/70 text-sm">Drafting Pitch Deck</div>
                    </div>
                    <div className="bg-red-500/20 backdrop-blur p-2 rounded-full text-red-500">
                      <MicOff size={16} />
                    </div>
                  </div>
                </div>
                {/* Person 3 */}
                <div className="relative rounded-2xl overflow-hidden bg-gray-900">
                  <img src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=800&q=80" alt="Elena" className="w-full h-full object-cover opacity-80 mix-blend-luminosity hover:mix-blend-normal transition-all duration-700" />
                  <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end">
                    <div>
                      <div className="text-white font-medium">Elena Rodriguez</div>
                      <div className="text-white/70 text-sm">Coding User Auth</div>
                    </div>
                    <div className="bg-red-500/20 backdrop-blur p-2 rounded-full text-red-500">
                      <MicOff size={16} />
                    </div>
                  </div>
                </div>
                {/* Person 4 */}
                <div className="relative rounded-2xl overflow-hidden bg-gray-900">
                  <img src="https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=800&q=80" alt="David" className="w-full h-full object-cover opacity-80 mix-blend-luminosity hover:mix-blend-normal transition-all duration-700" />
                  <div className="absolute bottom-4 left-4 right-4 flex justify-between items-end">
                    <div>
                      <div className="text-white font-medium">David Kim</div>
                      <div className="text-white/70 text-sm">Reviewing PRs</div>
                    </div>
                    <div className="bg-red-500/20 backdrop-blur p-2 rounded-full text-red-500">
                      <MicOff size={16} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Specs below device */}
          <div className="grid grid-cols-3 gap-8 max-w-3xl mx-auto mt-16 text-center">
            <div>
              <div className="text-4xl font-semibold tracking-tight text-black mb-2">75 min</div>
              <div className="text-sm text-gray-500 font-medium">Deep focus. Mics muted.</div>
            </div>
            <div className="border-x border-gray-200">
              <div className="text-4xl font-semibold tracking-tight text-black mb-2">15 min</div>
              <div className="text-sm text-gray-500 font-medium">Talk shop & recharge.</div>
            </div>
            <div>
              <div className="text-4xl font-semibold tracking-tight text-black mb-2">Up to 6</div>
              <div className="text-sm text-gray-500 font-medium">People per room.</div>
            </div>
          </div>
        </div>
      </section>

      {/* The Problem */}
      <section className="py-32 px-6 bg-white border-t border-gray-100">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-4xl md:text-5xl font-semibold section-headline mb-8 text-balance">
            Working alone is the loneliest way to do your best work.
          </h2>
          <p className="text-xl text-gray-500 leading-relaxed font-light text-balance max-w-2xl mx-auto">
            You are a team of one. Nobody sees your hours. Nobody pushes you to start. 
            Nobody knows whether you executed — so most days, quietly, you didn't.
          </p>
        </div>
      </section>

      {/* Value Points - Clean Minimal Grid */}
      <section className="py-24 px-6 bg-[#FBFBFD]">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-3 gap-12 md:gap-8">
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-blue-50 text-[#0071E3] rounded-2xl flex items-center justify-center mb-6">
                <Video size={32} strokeWidth={1.5} />
              </div>
              <h3 className="text-2xl font-semibold tracking-tight mb-3">A live room, on demand.</h3>
              <p className="text-gray-500 leading-relaxed">Drop in solo, 1:1, or a group of six. The room is always ready when you are.</p>
            </div>
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-blue-50 text-[#0071E3] rounded-2xl flex items-center justify-center mb-6">
                <MicOff size={32} strokeWidth={1.5} />
              </div>
              <h3 className="text-2xl font-semibold tracking-tight mb-3">Mics muted for 75 min.</h3>
              <p className="text-gray-500 leading-relaxed">Cameras on. No small talk. You set a goal and you execute.</p>
            </div>
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-blue-50 text-[#0071E3] rounded-2xl flex items-center justify-center mb-6">
                <Clock size={32} strokeWidth={1.5} />
              </div>
              <h3 className="text-2xl font-semibold tracking-tight mb-3">15 minutes back.</h3>
              <p className="text-gray-500 leading-relaxed">Talk shop, recharge, reset. Then back to deep focus.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Method / Ultradian Rhythm */}
      <section id="method" className="py-32 px-6 bg-black text-white">
        <div className="max-w-6xl mx-auto grid md:grid-cols-2 gap-16 items-center">
          <div>
            <div className="text-blue-400 font-semibold tracking-widest uppercase text-sm mb-6">The Method</div>
            <h2 className="text-5xl md:text-6xl font-semibold section-headline mb-6 text-balance">
              The 90-minute cycle.
            </h2>
            <p className="text-xl text-gray-400 leading-relaxed font-light mb-8">
              Start with two 90-minute sprints a day, build to six. The 90-minute cycle is your brain's natural basic rest-activity cycle.
            </p>
            <ul className="space-y-6">
              <li className="flex items-start gap-4">
                <div className="bg-white/10 p-2 rounded-full mt-1">
                  <Play size={16} className="text-white" />
                </div>
                <div>
                  <div className="text-xl font-medium mb-1">75 minutes of execution</div>
                  <div className="text-gray-400">Single-tasking focus. Mic muted.</div>
                </div>
              </li>
              <li className="flex items-start gap-4">
                <div className="bg-white/10 p-2 rounded-full mt-1">
                  <Clock size={16} className="text-white" />
                </div>
                <div>
                  <div className="text-xl font-medium mb-1">15 minutes of recovery</div>
                  <div className="text-gray-400">Talk, rest, repeat.</div>
                </div>
              </li>
            </ul>
          </div>
          <div className="bg-gray-900 rounded-[2rem] p-12 flex flex-col items-center justify-center border border-gray-800 hardware-shadow aspect-square relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-transparent opacity-50"></div>
            <div className="relative z-10 w-full">
              <div className="flex items-center justify-between mb-4 text-sm font-medium text-gray-400 uppercase tracking-widest">
                <span>0 min</span>
                <span>Focus Cycle</span>
                <span>90 min</span>
              </div>
              <div className="h-4 bg-gray-800 rounded-full overflow-hidden flex w-full">
                <div className="h-full bg-blue-500 w-[83.33%]"></div>
                <div className="h-full bg-gray-700 w-[16.67%]"></div>
              </div>
              <div className="flex justify-between mt-4 text-lg">
                <span className="font-medium">75m Focus</span>
                <span className="text-gray-500">15m Break</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pillars */}
      <section id="pillars" className="py-32 px-6 bg-white border-b border-gray-100">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-24">
            <h2 className="text-4xl md:text-5xl font-semibold section-headline mb-6">Built on three pillars.</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-16">
            <div>
              <div className="text-[#0071E3] font-semibold text-lg mb-4">01. Community</div>
              <h3 className="text-3xl font-semibold mb-4 tracking-tight">You are not the only one doing this.</h3>
            </div>
            <div>
              <div className="text-[#0071E3] font-semibold text-lg mb-4">02. Accountability</div>
              <h3 className="text-3xl font-semibold mb-4 tracking-tight">You don't drift in a room. You don't lie to a room.</h3>
            </div>
            <div>
              <div className="text-[#0071E3] font-semibold text-lg mb-4">03. Execution</div>
              <h3 className="text-3xl font-semibold mb-4 tracking-tight">Hidden work fails quietly. Visible work compounds.</h3>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing - Apple Style Clean Cards */}
      <section id="pricing" className="py-32 px-6 bg-[#FBFBFD]">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-4xl md:text-5xl font-semibold section-headline mb-6">Simple pricing.</h2>
            <p className="text-xl text-gray-500 font-light">7-day free trial. No card to start. Cancel anytime.</p>
          </div>

          <div className="grid md:grid-cols-2 gap-8">
            <div className="bg-white p-12 rounded-[2rem] hardware-shadow border border-gray-100 flex flex-col">
              <h3 className="text-2xl font-semibold mb-2">Monthly</h3>
              <p className="text-gray-500 mb-8">For individuals and solo workers.</p>
              <div className="mb-8">
                <span className="text-5xl font-semibold tracking-tight">$35</span>
                <span className="text-gray-500">/mo</span>
              </div>
              <ul className="space-y-4 mb-10 flex-1">
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> Unlimited live rooms</li>
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> 90-minute sprint cycles</li>
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> Accountability tracking</li>
              </ul>
              <button className="w-full bg-gray-100 text-black px-6 py-4 rounded-xl font-medium hover:bg-gray-200 transition-colors">
                Start Monthly Trial
              </button>
            </div>

            <div className="bg-black text-white p-12 rounded-[2rem] hardware-shadow border border-gray-800 flex flex-col relative overflow-hidden">
              <div className="absolute top-0 right-0 bg-[#0071E3] text-white text-xs font-bold px-4 py-2 rounded-bl-xl uppercase tracking-wider">
                Save $145
              </div>
              <h3 className="text-2xl font-semibold mb-2">Annual</h3>
              <p className="text-gray-400 mb-8">Commit to your best work.</p>
              <div className="mb-8">
                <span className="text-5xl font-semibold tracking-tight">$275</span>
                <span className="text-gray-400">/yr</span>
              </div>
              <ul className="space-y-4 mb-10 flex-1">
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> Unlimited live rooms</li>
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> 90-minute sprint cycles</li>
                <li className="flex items-center gap-3"><Check size={18} className="text-[#0071E3]" /> Accountability tracking</li>
              </ul>
              <button className="w-full bg-[#0071E3] text-white px-6 py-4 rounded-xl font-medium hover:bg-blue-600 transition-colors">
                Start Annual Trial
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-32 px-6 bg-white text-center">
        <h2 className="text-4xl md:text-6xl font-semibold section-headline max-w-4xl mx-auto mb-8 text-balance">
          Next week the work is on the calendar — or it is not.
        </h2>
        <p className="text-2xl text-gray-500 font-light mb-12">Decide now.</p>
        <button className="bg-black text-white px-10 py-5 rounded-full text-xl font-medium hover:bg-gray-800 transition-colors">
          Start 7-day free trial
        </button>
      </section>

      {/* Footer */}
      <footer className="py-12 px-6 border-t border-gray-200 bg-[#FBFBFD] text-sm text-gray-500">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center gap-4">
          <div>© {new Date().getFullYear()} Ultradia. All rights reserved.</div>
          <div className="flex gap-6">
            <a href="#" className="hover:text-black transition-colors">Privacy</a>
            <a href="#" className="hover:text-black transition-colors">Terms</a>
            <a href="#" className="hover:text-black transition-colors">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
