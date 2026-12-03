import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import MethodExplainerModal from "../onboarding/MethodExplainerModal";
import { BrandText } from "../Logo";

const AboutPage = ({ user }) => {
  const navigate = useNavigate();
  const [methodOpen, setMethodOpen] = useState(false);
  return (
    <div className="bg-[#ffffff] min-h-screen" style={{ fontFamily: "Roboto, sans-serif" }}>
      <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} />

      <section className="px-6 lg:px-10 pt-16 pb-16 max-w-3xl mx-auto" data-testid="about-hero">
        <h1 className="text-[color:var(--text-primary)] font-display font-normal text-4xl sm:text-5xl lg:text-6xl leading-[1.08] tracking-tight">
          I built this.
        </h1>

        <div className="media-raised mt-8 mb-12 rounded-2xl overflow-hidden border border-[var(--border-light)] bg-white max-w-md">
          <img
            src="https://customer-assets.emergentagent.com/job_91ec0c98-4a78-466f-ad22-4328e44f034d/artifacts/3dwo8mkd_Pete%20Coffee%20house%20%20image%20-%200725.jpeg"
            alt="Peter Moulton"
            className="w-full h-auto"
            data-testid="about-peter-photo"
          />
          <div className="px-5 py-4">
            <p className="text-[color:var(--text-primary)] font-semibold">Peter Moulton</p>
            <p className="text-[color:var(--text-primary)] text-sm mt-0.5"><BrandText>Founder, UpSprint.io  ·  Author of UP</BrandText></p>
          </div>
        </div>

        <div className="space-y-6 text-[color:var(--text-primary)] text-lg leading-[1.75]">
          <p><BrandText>I am Peter Moulton. I have spent decades helping people and teams do their most focused work. I built UpSprint.io because individuals, team leads, and organization owners kept asking me for the same thing: the system the best teams ran on, in a tool the whole room could use.</BrandText></p>
          <p>
            For two decades I installed the Ultradian rhythm inside teams of every kind. Six 90-minute sprints. The
            work that mattered on the calendar before the week started. The work that did not get done was visible
            by Friday. Teams that ran this rhythm doubled their output inside twelve months. Not because of
            motivation. Because of structure.
          </p>
          <p>
            People working solo could see it working. They could not afford the coaching that came with it. Team
            leads wanted it for their people without rebuilding their tech stack. Organization owners wanted a culture
            of execution that did not collapse the minute they walked out of the office. So I built the structure into
            software, stripped the cost of full-time coaching out of it, and put it in front of everyone who needs
            it: individuals, teams of any size, and organizations running a hundred people in the room.
          </p>
          <p><BrandText>That is who UpSprint.io is for. That is who I built this for. If that is you, the next move is to try it for a week and see what changes.</BrandText></p>
          <p className="font-semibold">$29 a month per person. 7-day free trial. Cancel any time. Team and organization rollouts welcome.</p>
        </div>

        <button
          onClick={() => navigate(user ? "/app" : "/auth?mode=signup")}
          className="mt-10 px-8 py-4 rounded-full bg-[var(--accent)] bg-gradient-to-b from-white/[0.15] to-black/[0.08] hover:bg-[var(--accent-hover)] motion-safe:hover:-translate-y-px text-[color:var(--action-text)] font-medium text-lg transition-all"
          data-testid="about-cta"
        >
          Start your free trial
        </button>

        <div className="mt-6">
          <button
            onClick={() => setMethodOpen(true)}
            className="text-theme-text-primary/70 hover:text-[color:var(--text-primary)] text-sm font-medium underline underline-offset-4 transition-colors"
            data-testid="about-method-explainer-open"
          >
            How the Ultradian Method© works
          </button>
        </div>
      </section>

      <UltradiaFooter />

      <MethodExplainerModal
        isOpen={methodOpen}
        onClose={() => setMethodOpen(false)}
        ctaLabel="Close"
      />
    </div>
  );
};

export default AboutPage;
