import React, { useEffect, useState } from "react";
import { MicOff, Video, Clock, Users, ArrowRight, Play, Check } from "lucide-react";
import "./GoogleSpectrum.css";

import goldEmblem from "./assets/gold-emblem.svg";
import personRoom1 from "./assets/person-room-1.png";
import personRoom2 from "./assets/person-room-2.png";
import personRoom3 from "./assets/person-room-3.png";
import personRoom4 from "./assets/person-room-4.png";
import personAvatar1 from "./assets/person-avatar-1.png";
import personAvatar2 from "./assets/person-avatar-2.png";
import personAvatar3 from "./assets/person-avatar-3.png";

export default function GoogleSpectrum() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <div className="google-spectrum-theme min-h-screen relative overflow-hidden">
      {/* Navigation */}
      <nav className={`fixed top-0 w-full z-50 transition-all duration-300 ${scrolled ? 'gs-nav py-3' : 'py-5'}`}>
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between">
          <div className="flex items-center gap-10">
            <a href="#" className="flex items-center gap-3 group">
              <div className="w-8 h-8 rounded-lg bg-[#4285F4] flex items-center justify-center text-white font-display font-bold text-xl group-hover:bg-[#3b78e7] transition-colors">
                U
              </div>
              <span className="text-2xl font-display font-bold tracking-tight text-[#202124]">Ultradia</span>
            </a>
            <div className="hidden md:flex gap-8 text-[15px] font-body text-[#5F6368] font-medium">
              <a href="#method" className="hover:text-[#4285F4] transition-colors">Method</a>
              <a href="#pillars" className="hover:text-[#4285F4] transition-colors">Pillars</a>
              <a href="#social" className="hover:text-[#4285F4] transition-colors">Stories</a>
              <a href="#pricing" className="hover:text-[#4285F4] transition-colors">Pricing</a>
            </div>
          </div>
          <div className="flex items-center gap-4 text-[15px] font-body font-medium">
            <a href="#" className="text-[#5F6368] hover:text-[#4285F4] transition-colors hidden sm:block px-4">Sign in</a>
            <button className="gs-btn-primary px-6 py-2.5">
              Start free trial
            </button>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative pt-32 pb-24 px-6 md:pt-40 md:pb-32 overflow-hidden flex flex-col items-center text-center">
        {/* Colorful Blobs */}
        <div className="absolute top-[10%] left-[20%] w-[400px] h-[400px] rounded-full gs-blob-1 -z-10"></div>
        <div className="absolute top-[30%] right-[15%] w-[450px] h-[450px] rounded-full gs-blob-2 -z-10"></div>
        <div className="absolute bottom-[-10%] left-[40%] w-[350px] h-[350px] rounded-full gs-blob-3 -z-10"></div>
        
        <div className="inline-flex items-center gap-2 px-4 py-1.5 mb-8 rounded-full gs-pill-blue font-body text-sm font-semibold tracking-wide uppercase">
          <span className="w-2 h-2 rounded-full bg-[#4285F4] animate-pulse"></span>
          Live virtual coworking
        </div>
        
        <h1 className="text-5xl md:text-7xl lg:text-[5.5rem] font-display font-bold leading-[1.05] max-w-5xl mx-auto mb-8 text-[#202124]">
          Virtual Coworking.<br />
          <span className="gs-text-gradient">Collaborative Accountability.</span><br />
          Transparent Execution.
        </h1>
        
        <p className="text-xl md:text-2xl font-body text-[#5F6368] max-w-2xl mx-auto mb-12 font-normal leading-relaxed">
          Drop into a live room and do your best work.
        </p>
        
        <div className="flex flex-col sm:flex-row gap-4 mb-24 font-body">
          <button className="gs-btn-primary px-8 py-4 text-lg">
            Start 7-day free trial
          </button>
          <button className="gs-btn-secondary px-8 py-4 text-lg flex items-center justify-center gap-2">
            See live rooms <ArrowRight size={18} className="text-[#5F6368]" />
          </button>
        </div>

        {/* The Device / Room Mockup */}
        <div className="w-full max-w-5xl mx-auto relative z-10">
          <div className="bg-white rounded-t-3xl md:rounded-t-[40px] p-2 md:p-3 shadow-[0_-20px_60px_-15px_rgba(66,133,244,0.15)] border border-[#e8eaed] border-b-0">
            <div className="bg-[#f1f3f4] rounded-t-2xl md:rounded-t-[32px] overflow-hidden flex flex-col relative aspect-[16/9] md:aspect-[21/9] border border-black/5">
              
              {/* Room Header */}
              <div className="absolute top-0 w-full p-4 md:p-6 flex justify-between items-center z-20 bg-white/80 backdrop-blur-md border-b border-black/5 font-body">
                <div className="flex items-center gap-3">
                  <div className="bg-red-50 text-red-600 px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-red-600 rounded-full"></div>
                    Recording disabled
                  </div>
                </div>
                <div className="text-center absolute left-1/2 -translate-x-1/2">
                  <div className="text-2xl md:text-3xl font-display font-bold text-[#202124] tabular-nums">74:12</div>
                  <div className="text-[10px] text-[#4285F4] font-bold uppercase tracking-wider mt-0.5">Deep Focus</div>
                </div>
                <div className="flex gap-2">
                  <div className="w-10 h-10 rounded-full bg-white shadow-sm border border-black/5 flex items-center justify-center text-[#5F6368]">
                    <Users size={18} />
                  </div>
                </div>
              </div>

              {/* Room Participants Grid */}
              <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3 p-2 md:p-3 mt-[72px] md:mt-[88px] font-body bg-[#f1f3f4]">
                {[
                  { name: "Sarah J.", task: "Finishing Q3 Report", img: personRoom1, color: "border-[#4285F4]" },
                  { name: "Marcus C.", task: "Drafting Pitch Deck", img: personRoom2, color: "border-[#34A853]" },
                  { name: "Elena R.", task: "Coding User Auth", img: personRoom3, color: "border-[#EA4335]" },
                  { name: "David K.", task: "Reviewing PRs", img: personRoom4, color: "border-[#FBBC04]" }
                ].map((user, i) => (
                  <div key={i} className={`relative rounded-xl md:rounded-2xl overflow-hidden bg-white shadow-sm border-2 ${user.color} group`}>
                    <img src={user.img} alt={user.name} className="absolute inset-0 w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#202124]/80 via-[#202124]/10 to-transparent"></div>
                    <div className="absolute bottom-3 left-3 right-3 flex justify-between items-end">
                      <div>
                        <div className="text-white font-semibold text-sm md:text-base">{user.name}</div>
                        <div className="text-white/80 text-xs mt-0.5 font-medium">{user.task}</div>
                      </div>
                      <div className="bg-red-500/90 backdrop-blur-sm p-1.5 rounded-full text-white">
                        <MicOff size={12} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Value Strip */}
      <div className="bg-[#F8F9FA] py-16 border-y border-[#e8eaed]">
        <div className="max-w-6xl mx-auto px-6 grid md:grid-cols-3 gap-8 md:gap-12 text-center font-body">
          <div className="gs-card p-8">
            <div className="w-12 h-12 rounded-2xl gs-pill-blue flex items-center justify-center mx-auto mb-6">
              <Video size={24} />
            </div>
            <div className="text-xl font-bold mb-3 text-[#202124]">A live room, on demand.</div>
            <div className="text-[#5F6368] font-medium leading-relaxed text-base">Drop in solo, 1:1, or a group of six. The room is always ready when you are.</div>
          </div>
          <div className="gs-card p-8">
            <div className="w-12 h-12 rounded-2xl gs-pill-red flex items-center justify-center mx-auto mb-6">
              <MicOff size={24} />
            </div>
            <div className="text-xl font-bold mb-3 text-[#202124]">Mics muted for 75 minutes.</div>
            <div className="text-[#5F6368] font-medium leading-relaxed text-base">Cameras on. No small talk. You execute.</div>
          </div>
          <div className="gs-card p-8">
            <div className="w-12 h-12 rounded-2xl gs-pill-green flex items-center justify-center mx-auto mb-6">
              <Clock size={24} />
            </div>
            <div className="text-xl font-bold mb-3 text-[#202124]">15 minutes back.</div>
            <div className="text-[#5F6368] font-medium leading-relaxed text-base">Talk shop, recharge, then execute again.</div>
          </div>
        </div>
      </div>

      {/* The Problem Section */}
      <section className="py-32 px-6">
        <div className="max-w-4xl mx-auto text-center">
          <p className="inline-flex px-3 py-1 rounded-full gs-pill-red text-xs font-bold tracking-wider uppercase mb-6">
            The Killer
          </p>
          <h2 className="text-4xl md:text-6xl font-display font-bold mb-8 text-[#202124] leading-tight">
            Working alone is the loneliest way to do your best work.
          </h2>
          <p className="text-xl md:text-2xl text-[#5F6368] leading-relaxed font-body font-medium text-balance max-w-3xl mx-auto">
            You are a team of one. Nobody sees your hours. Nobody pushes you to start. 
            Nobody knows whether you executed. So most days, quietly, you didn't.
          </p>
        </div>
      </section>

      {/* Pillars Section */}
      <section id="pillars" className="py-32 px-6 bg-[#F8F9FA]">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-20">
            <p className="inline-flex px-3 py-1 rounded-full gs-pill-blue text-xs font-bold tracking-wider uppercase mb-6">
              The Three Pillars
            </p>
            <h2 className="text-4xl md:text-6xl font-display font-bold text-[#202124]">
              Three things make a room work.
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-8 font-body">
            <div className="gs-card p-10">
              <div className="text-5xl font-display font-bold text-gray-200 mb-6">01</div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">You are not the only one doing this.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                You sit down to work and other people are already in the room doing the same thing. 
                Some days you pair with one person. Some days you sit with five. 
                The isolation breaks the moment you join.
              </p>
            </div>
            <div className="gs-card p-10 relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-[#FBBC04] opacity-10 rounded-bl-full -mr-8 -mt-8"></div>
              <div className="text-5xl font-display font-bold text-gray-200 mb-6">02</div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">You don't drift in a room.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                When other people are in the session, you don't scroll. 
                Telling a room you'll finish the thing is harder to skip than telling yourself. 
                Discipline is not your problem. Witnesses are.
              </p>
            </div>
            <div className="gs-card p-10">
              <div className="text-5xl font-display font-bold text-gray-200 mb-6">03</div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">Visible work compounds.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                Two 90-minute sprints a day, minimum. Your goals are visible to the room while you work. 
                Nobody has to recap the week. The week gets better because nothing hides.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* The Method Section */}
      <section id="method" className="py-32 px-6">
        <div className="max-w-6xl mx-auto gs-card overflow-hidden">
          <div className="grid md:grid-cols-2">
            <div className="p-12 md:p-16 flex flex-col justify-center">
              <p className="inline-flex px-3 py-1 rounded-full gs-pill-green text-xs font-bold tracking-wider uppercase mb-6 self-start">
                The Method
              </p>
              <h2 className="text-4xl md:text-5xl font-display font-bold mb-6 text-[#202124] leading-tight">
                Start with two 90-minute sprints a day. Build to six.
              </h2>
              <p className="text-lg text-[#5F6368] font-body font-medium mb-12">
                The room runs on the ultradian rhythm, the natural 90-minute cycle your brain already follows. 
                Work with it instead of against it.
              </p>
              
              <ul className="space-y-8 font-body">
                <li className="flex gap-4">
                  <div className="w-8 h-8 rounded-full bg-[#4285F4] text-white flex items-center justify-center font-bold flex-shrink-0">1</div>
                  <div>
                    <div className="text-xl font-bold mb-1 text-[#202124]">75 minutes of focus</div>
                    <div className="text-[#5F6368] font-medium leading-relaxed">Single-tasking. Mics muted. No meetings, no inbox. Just the one thing you said you would do.</div>
                  </div>
                </li>
                <li className="flex gap-4">
                  <div className="w-8 h-8 rounded-full bg-[#34A853] text-white flex items-center justify-center font-bold flex-shrink-0">2</div>
                  <div>
                    <div className="text-xl font-bold mb-1 text-[#202124]">15 minutes to recover</div>
                    <div className="text-[#5F6368] font-medium leading-relaxed">Mics open. Step away, refill, talk shop. Recovery is part of the work. Then you go again.</div>
                  </div>
                </li>
              </ul>
            </div>
            
            <div className="bg-[#202124] p-12 md:p-16 flex items-center justify-center relative overflow-hidden">
              <div className="absolute top-0 right-0 w-[400px] h-[400px] gs-blob-3 opacity-20"></div>
              <div className="absolute bottom-0 left-0 w-[300px] h-[300px] gs-blob-1 opacity-20"></div>
              
              <div className="relative z-10 w-full max-w-sm font-body bg-white/10 backdrop-blur-xl p-8 rounded-3xl border border-white/20">
                <div className="flex items-center justify-between mb-6 text-xs text-white/60 font-bold uppercase tracking-wider">
                  <span>Start</span>
                  <span>90 min cycle</span>
                  <span>End</span>
                </div>
                <div className="h-4 bg-black/20 rounded-full overflow-hidden flex w-full">
                  <div className="h-full bg-[#4285F4] w-[83.33%]"></div>
                  <div className="h-full bg-[#34A853] w-[16.67%]"></div>
                </div>
                <div className="flex justify-between mt-6 text-sm font-bold">
                  <span className="text-[#4285F4]">75m Focus</span>
                  <span className="text-[#34A853]">15m Recover</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Audiences */}
      <section className="py-32 px-6 bg-[#F8F9FA] border-t border-[#e8eaed]">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-20">
            <p className="inline-flex px-3 py-1 rounded-full gs-pill-yellow text-xs font-bold tracking-wider uppercase mb-6">
              Who shows up
            </p>
            <h2 className="text-4xl md:text-6xl font-display font-bold text-[#202124] max-w-4xl mx-auto">
              Built for anyone who works on their own.
            </h2>
          </div>

          <div className="grid md:grid-cols-3 gap-6 font-body">
            <div className="bg-white rounded-3xl p-10 border border-[#e8eaed] shadow-sm hover:shadow-lg transition-shadow">
              <div className="w-12 h-12 rounded-2xl gs-pill-blue flex items-center justify-center mb-6">
                <Users size={24} />
              </div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">Freelancers, founders, makers.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                Anyone whose best work happens in long, uninterrupted blocks. Drop in, lock in, execute.
              </p>
            </div>
            <div className="bg-white rounded-3xl p-10 border-2 border-[#4285F4] shadow-md relative transform md:-translate-y-4">
              <div className="absolute top-0 right-0 bg-[#4285F4] text-white text-xs font-bold px-3 py-1 rounded-bl-xl rounded-tr-xl uppercase tracking-wider">Most Popular</div>
              <div className="w-12 h-12 rounded-2xl gs-pill-red flex items-center justify-center mb-6">
                <Users size={24} />
              </div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">Remote teams that execute together.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                Pull your team into one room. Everyone heads-down at the same time. The work gets seen, not just discussed.
              </p>
            </div>
            <div className="bg-white rounded-3xl p-10 border border-[#e8eaed] shadow-sm hover:shadow-lg transition-shadow">
              <div className="w-12 h-12 rounded-2xl gs-pill-green flex items-center justify-center mb-6">
                <Users size={24} />
              </div>
              <h3 className="text-2xl font-display font-bold mb-4 text-[#202124]">Deep, solitary work, made social.</h3>
              <p className="text-[#5F6368] font-medium leading-relaxed">
                Theses, dissertations, novels, side projects. The hardest solo work gets easier with a room around it.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Social Proof / Testimonials Section */}
      <section id="social" className="py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-20">
            <h2 className="text-4xl md:text-5xl font-display font-bold text-[#202124]">
              The room changes the work.
            </h2>
          </div>
          <div className="grid md:grid-cols-3 gap-8 font-body">
            {[
              { img: personAvatar1, quote: "For the first time in years, I actually shut down my laptop at 5pm. Two sprints a day did more for my progress than endless 12-hour days of drifting.", name: "Jessica T.", role: "Independent Designer", color: "bg-blue-50 text-blue-900 border-blue-100" },
              { img: personAvatar2, quote: "It's surprisingly human. Just seeing someone else nod in the corner of my screen before we both mute and dive in... it completely removes the isolation of remote work.", name: "Michael R.", role: "Startup Founder", color: "bg-green-50 text-green-900 border-green-100" },
              { img: personAvatar3, quote: "I tried every focus app. None of it mattered until I had witnesses. The accountability of a live room is the only thing that consistently gets me started.", name: "Sarah L.", role: "Technical Writer", color: "bg-yellow-50 text-yellow-900 border-yellow-100" }
            ].map((testimonial, i) => (
              <div key={i} className={`p-8 rounded-3xl border ${testimonial.color} relative`}>
                <div className="text-4xl font-display font-bold opacity-20 absolute top-6 right-6">"</div>
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-14 h-14 rounded-full overflow-hidden shadow-sm border-2 border-white">
                    <img src={testimonial.img} alt={testimonial.name} className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="font-bold text-[15px]">{testimonial.name}</div>
                    <div className="opacity-70 text-xs mt-0.5 font-bold uppercase tracking-wider">{testimonial.role}</div>
                  </div>
                </div>
                <p className="opacity-90 leading-relaxed font-medium">"{testimonial.quote}"</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-32 px-6 bg-[#202124] text-white text-center relative overflow-hidden">
        <div className="absolute top-0 right-0 w-[500px] h-[500px] gs-blob-1 opacity-20"></div>
        <div className="absolute bottom-0 left-0 w-[500px] h-[500px] gs-blob-2 opacity-20"></div>
        
        <div className="max-w-4xl mx-auto relative z-10">
          <p className="inline-flex px-3 py-1 rounded-full bg-white/10 text-white text-xs font-bold tracking-wider uppercase mb-8">
            Pricing
          </p>
          <h2 className="text-5xl md:text-7xl font-display font-bold mb-8">
            $35 a month or $275 a year.
          </h2>
          <p className="text-xl text-white/70 font-body font-medium mb-12 max-w-2xl mx-auto">
            7 days free. Go monthly at $35, or annual at $275 and save $145 a year. Same room either way.
          </p>

          <button className="bg-white text-[#202124] px-10 py-5 rounded-full text-lg font-bold hover:bg-[#F8F9FA] transition-all duration-300 shadow-xl shadow-black/20 hover:scale-105">
            Start your free trial
          </button>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-32 px-6 text-center">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-4xl md:text-6xl font-display font-bold mb-8 text-[#202124]">
            Next week the work is on the calendar or it is not.
          </h2>
          <p className="text-2xl font-body text-[#5F6368] font-medium mb-12">
            Decide now.
          </p>
          <button className="gs-btn-primary px-10 py-5 text-lg shadow-xl shadow-blue-500/20 hover:scale-105">
            Start 7-day free trial
          </button>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 px-6 border-t border-[#e8eaed] bg-[#F8F9FA] font-body text-sm text-[#5F6368] font-medium">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 rounded bg-[#4285F4] flex items-center justify-center text-white font-display font-bold text-xs">U</div>
            <span>© {new Date().getFullYear()} Ultradia. All rights reserved.</span>
          </div>
          <div className="flex gap-8">
            <a href="#" className="hover:text-[#4285F4] transition-colors">Privacy</a>
            <a href="#" className="hover:text-[#4285F4] transition-colors">Terms</a>
            <a href="#" className="hover:text-[#4285F4] transition-colors">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
