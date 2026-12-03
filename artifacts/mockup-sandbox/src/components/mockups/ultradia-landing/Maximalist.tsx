import React, { useEffect } from 'react';
import './Maximalist.css';
import { ArrowRight, Zap, Users, Clock, Shield, Flame, Activity } from 'lucide-react';

export function Maximalist() {
  return (
    <div className="maximalist-theme relative min-h-screen w-full overflow-x-hidden selection:bg-[#E8FF00] selection:text-black">
      <div className="max-noise-overlay"></div>
      
      {/* Navbar */}
      <nav className="fixed top-0 w-full z-40 border-b-4 border-white bg-[#050505] px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-[#FF0066] max-brutal-border max-font-mono text-white flex items-center justify-center font-bold">U</div>
          <span className="text-2xl font-black tracking-tighter text-white uppercase">Ultradia</span>
        </div>
        <div className="hidden md:flex gap-8 max-font-mono text-sm uppercase tracking-widest font-bold">
          <a href="#how" className="hover:text-[#E8FF00] transition-colors">The Method</a>
          <a href="#rooms" className="hover:text-[#E8FF00] transition-colors">Rooms</a>
          <a href="#pricing" className="hover:text-[#E8FF00] transition-colors">Pricing</a>
        </div>
        <button className="bg-[#E8FF00] text-black max-font-mono font-bold uppercase px-6 py-2 max-brutal-border max-hover-lift">
          Start Free
        </button>
      </nav>

      {/* Hero Section */}
      <section className="pt-32 pb-20 px-6 min-h-[90vh] flex flex-col justify-center relative overflow-hidden">
        {/* Decorative elements */}
        <div className="absolute top-40 right-10 w-64 h-64 bg-[#FF0066] rounded-full mix-blend-screen filter blur-[80px] opacity-60 animate-pulse"></div>
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-[#430099] rounded-full mix-blend-screen filter blur-[100px] opacity-60"></div>
        
        <div className="max-w-7xl mx-auto w-full relative z-10 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-8 flex flex-col items-start">
            <div className="inline-block bg-[#00FF99] text-black max-font-mono font-bold px-4 py-1 max-brutal-border mb-8 transform -rotate-2">
              STOP GRINDING. START SPRINTING.
            </div>
            
            <h1 className="text-[12vw] leading-[0.85] font-black uppercase tracking-tighter mb-8">
              <span className="block">Do Deep</span>
              <span className="block max-text-outline">Work.</span>
              <span className="block text-[#E8FF00]">Not Busy</span>
              <span className="block">Work.</span>
            </h1>
            
            <p className="max-font-mono text-xl md:text-2xl max-w-2xl mb-12 border-l-4 border-[#FF0066] pl-6 py-2">
              Join live virtual coworking rooms. Work in focused 90-minute sprints. Actually get things done without burning out.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-6">
              <button className="bg-[#FF0066] text-white text-xl font-black uppercase px-12 py-6 max-brutal-border max-hover-lift flex items-center justify-center gap-4">
                Join a Room Now <ArrowRight size={28} strokeWidth={3} />
              </button>
              <button className="bg-white text-black text-xl font-black uppercase px-12 py-6 max-brutal-border max-hover-lift-pink flex items-center justify-center gap-4">
                View Schedule
              </button>
            </div>
          </div>
          
          <div className="lg:col-span-4 relative hidden lg:block">
            <div className="absolute inset-0 bg-[#E8FF00] max-brutal-border transform rotate-6 scale-105 transition-transform duration-500 hover:rotate-12"></div>
            <img 
              src="/__mockup/images/maximalist-hero.png" 
              alt="Abstract energy" 
              className="relative z-10 w-full h-full object-cover max-brutal-border grayscale contrast-150 mix-blend-hard-light"
            />
            <img 
              src="/__mockup/images/maximalist-sticker-1.png" 
              alt="90 Min Sticker" 
              className="absolute -top-10 -right-10 z-20 w-40 h-40 transform rotate-12 drop-shadow-2xl"
            />
          </div>
        </div>
      </section>

      {/* Marquee */}
      <div className="max-marquee mt-10">
        <div className="max-marquee-content">
          <span>Focus</span>
          <span>•</span>
          <span>Momentum</span>
          <span>•</span>
          <span>Community</span>
          <span>•</span>
          <span>Accountability</span>
          <span>•</span>
          <span>Results</span>
          <span>•</span>
        </div>
        <div className="max-marquee-content" aria-hidden="true">
          <span>Focus</span>
          <span>•</span>
          <span>Momentum</span>
          <span>•</span>
          <span>Community</span>
          <span>•</span>
          <span>Accountability</span>
          <span>•</span>
          <span>Results</span>
          <span>•</span>
        </div>
      </div>

      {/* The Method Section */}
      <section id="how" className="py-32 px-6 bg-[#E8FF00] text-black">
        <div className="max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-2 gap-16 items-center mb-24">
            <div>
              <h2 className="text-7xl md:text-9xl font-black uppercase tracking-tighter leading-none mb-8">
                The 90<br/>Min<br/><span className="max-text-outline text-black">Cycle.</span>
              </h2>
            </div>
            <div className="space-y-8 max-font-mono text-xl font-bold">
              <p className="text-3xl border-b-4 border-black pb-8">
                Human attention is not infinite. Your brain is wired for 90-minute ultradian rhythms.
              </p>
              <p>
                We built a platform that forces you to align with your biology. Work in a live room for 90 minutes. Take a break. Repeat.
              </p>
              <p>
                It's not a timer. It's a synchronized global rhythm of high performers.
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            {[
              { num: "01", title: "Join a Room", desc: "Cameras on, mics off. Surround yourself with others in deep work.", icon: <Users size={48} /> },
              { num: "02", title: "Sprint", desc: "90 minutes of uninterrupted focus. No notifications. No context switching.", icon: <Zap size={48} /> },
              { num: "03", title: "Rest", desc: "Mandatory breaks. Recharge before the next cycle to avoid burnout.", icon: <Activity size={48} /> }
            ].map((step, i) => (
              <div key={i} className="bg-white max-brutal-border p-8 max-brutal-shadow max-hover-lift">
                <div className="text-6xl font-black text-[#FF0066] mb-6">{step.num}</div>
                <div className="mb-6">{step.icon}</div>
                <h3 className="text-3xl font-black uppercase mb-4">{step.title}</h3>
                <p className="max-font-mono font-bold">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Visual Break */}
      <section className="py-20 bg-[#FF0066] border-y-4 border-white overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 grid md:grid-cols-2 gap-12 items-center">
          <h2 className="text-6xl md:text-8xl font-black uppercase text-white leading-none">
            Hustle<br/>Culture<br/>Is A<br/><span className="text-[#E8FF00]">Scam.</span>
          </h2>
          <div className="relative">
             <div className="bg-[#430099] max-brutal-border max-brutal-shadow-white p-8 transform rotate-3">
               <p className="max-font-mono text-white text-2xl font-bold">
                 "I used to work 12 hours a day and got nothing done. Now I do three 90-minute sprints on Ultradia and my startup is actually growing."
               </p>
               <div className="mt-8 flex items-center gap-4 text-white">
                 <div className="w-16 h-16 bg-[#E8FF00] rounded-full max-brutal-border flex justify-center items-center font-bold text-black text-xl">S.D.</div>
                 <div>
                   <div className="font-black uppercase text-xl">Sarah Davis</div>
                   <div className="max-font-mono text-sm">Founder @ TechFlow</div>
                 </div>
               </div>
             </div>
          </div>
        </div>
      </section>

      {/* Rooms Section */}
      <section id="rooms" className="py-32 px-6 bg-[#050505] relative">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-20">
            <h2 className="text-6xl md:text-8xl font-black uppercase tracking-tighter text-[#00FF99] mb-6">
              Live Rooms
            </h2>
            <p className="max-font-mono text-2xl max-w-3xl mx-auto">
              Jump into an active sprint or schedule your next session.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-12">
            <div className="lg:col-span-8 bg-white max-brutal-border p-8 max-brutal-shadow-pink text-black">
              <div className="flex justify-between items-center mb-8 border-b-4 border-black pb-4">
                <h3 className="text-4xl font-black uppercase">Current Sprint</h3>
                <div className="bg-[#FF0066] text-white px-4 py-2 max-font-mono font-bold animate-pulse">
                  LIVE NOW
                </div>
              </div>
              
              <div className="flex flex-col md:flex-row gap-8 mb-8">
                <div className="flex-1">
                  <div className="text-8xl font-black tracking-tighter">45:12</div>
                  <div className="max-font-mono font-bold text-xl text-gray-500">REMAINING IN SPRINT</div>
                </div>
                <div className="flex-1 bg-[#E8FF00] max-brutal-border p-6 flex flex-col justify-center">
                  <div className="text-3xl font-black uppercase mb-2">Morning Deep Work</div>
                  <div className="flex items-center gap-2 max-font-mono font-bold">
                    <Users size={20} /> 1,204 Makers Active
                  </div>
                </div>
              </div>

              <img 
                src="/__mockup/images/maximalist-room.png" 
                alt="Room Preview" 
                className="w-full h-64 object-cover max-brutal-border mb-8 grayscale hover:grayscale-0 transition-all duration-500"
              />

              <button className="w-full bg-[#430099] text-white text-2xl font-black uppercase py-6 max-brutal-border max-hover-lift">
                Join Active Room
              </button>
            </div>

            <div className="lg:col-span-4 flex flex-col gap-8">
              {[
                { time: "11:00 AM", title: "Pre-Lunch Push", type: "Focus" },
                { time: "2:00 PM", title: "Afternoon Flow", type: "Deep Work" },
                { time: "4:30 PM", title: "Wrap Up Sprint", type: "Admin" }
              ].map((room, i) => (
                <div key={i} className="bg-[#111] max-brutal-border border-[#430099] p-6 hover:bg-[#430099] transition-colors group cursor-pointer">
                  <div className="text-[#00FF99] max-font-mono font-bold mb-2">{room.time}</div>
                  <h4 className="text-2xl font-black uppercase text-white mb-4 group-hover:text-[#E8FF00]">{room.title}</h4>
                  <div className="inline-block border-2 border-white px-3 py-1 text-xs max-font-mono font-bold text-white uppercase">
                    {room.type}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="py-32 px-6 bg-[#00FF99] text-black">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-6xl md:text-9xl font-black uppercase tracking-tighter text-center mb-24">
            No BS Pricing.
          </h2>

          <div className="grid md:grid-cols-3 gap-8 items-end">
            {/* Free */}
            <div className="bg-white max-brutal-border p-8 max-hover-lift">
              <h3 className="text-3xl font-black uppercase mb-2">Starter</h3>
              <div className="text-5xl font-black mb-6">$0<span className="text-xl">/mo</span></div>
              <ul className="space-y-4 max-font-mono font-bold mb-8">
                <li className="flex items-center gap-3"><Zap size={20} /> Basic live rooms</li>
                <li className="flex items-center gap-3"><Zap size={20} /> Standard 90-min cycles</li>
                <li className="flex items-center gap-3"><Zap size={20} /> Community chat</li>
              </ul>
              <button className="w-full border-4 border-black text-xl font-black uppercase py-4 hover:bg-black hover:text-[#00FF99] transition-colors">
                Start Free
              </button>
            </div>

            {/* Pro */}
            <div className="bg-black text-[#00FF99] max-brutal-border p-10 max-brutal-shadow transform md:-translate-y-8 max-hover-lift">
              <div className="bg-[#FF0066] text-white inline-block px-4 py-1 max-font-mono font-bold uppercase text-sm mb-6 max-brutal-border transform rotate-3">
                Most Popular
              </div>
              <h3 className="text-4xl font-black uppercase mb-2 text-white">Pro</h3>
              <div className="text-6xl font-black mb-8 text-[#E8FF00]">$12<span className="text-2xl">/mo</span></div>
              <ul className="space-y-4 max-font-mono font-bold mb-10 text-white">
                <li className="flex items-center gap-3"><Flame className="text-[#E8FF00]" size={20} /> Specialized focus rooms</li>
                <li className="flex items-center gap-3"><Flame className="text-[#E8FF00]" size={20} /> Analytics & streaks</li>
                <li className="flex items-center gap-3"><Flame className="text-[#E8FF00]" size={20} /> Custom cycle lengths</li>
                <li className="flex items-center gap-3"><Flame className="text-[#E8FF00]" size={20} /> Priority support</li>
              </ul>
              <button className="w-full bg-[#E8FF00] text-black max-brutal-border text-2xl font-black uppercase py-5 hover:bg-white transition-colors">
                Get Pro
              </button>
            </div>

            {/* Team */}
            <div className="bg-white max-brutal-border p-8 max-hover-lift">
              <h3 className="text-3xl font-black uppercase mb-2">Team</h3>
              <div className="text-5xl font-black mb-6">$49<span className="text-xl">/mo</span></div>
              <ul className="space-y-4 max-font-mono font-bold mb-8">
                <li className="flex items-center gap-3"><Shield size={20} /> Private team rooms</li>
                <li className="flex items-center gap-3"><Shield size={20} /> Team analytics dashboard</li>
                <li className="flex items-center gap-3"><Shield size={20} /> Shared commitments</li>
              </ul>
              <button className="w-full border-4 border-black text-xl font-black uppercase py-4 hover:bg-black hover:text-[#00FF99] transition-colors">
                Contact Sales
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Footer */}
      <footer className="py-32 px-6 bg-[#430099] text-center border-t-4 border-white">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-6xl md:text-[10vw] font-black uppercase text-white leading-[0.85] mb-12">
            START YOUR<br/><span className="text-[#FF0066] max-text-outline-primary">FIRST SPRINT.</span>
          </h2>
          <button className="bg-[#E8FF00] text-black text-3xl md:text-5xl font-black uppercase px-12 py-8 max-brutal-border max-brutal-shadow-pink max-hover-lift mx-auto flex items-center gap-6">
            Join The Movement <Zap size={48} strokeWidth={3} />
          </button>
          
          <div className="mt-32 max-font-mono font-bold text-white/50 flex flex-col md:flex-row justify-between items-center gap-6 border-t-2 border-white/20 pt-8">
            <div>© 2025 ULTRADIA INC.</div>
            <div className="flex gap-6">
              <a href="#" className="hover:text-white transition-colors">TWITTER</a>
              <a href="#" className="hover:text-white transition-colors">INSTAGRAM</a>
              <a href="#" className="hover:text-white transition-colors">TERMS</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
