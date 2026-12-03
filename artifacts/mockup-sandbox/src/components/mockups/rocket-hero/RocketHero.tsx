import React, { useState } from "react";
import "./_group.css";

export function RocketHero() {
  const [started, setStarted] = useState(false);

  return (
    <section className="rocketHero" aria-label="UpSprint.io focus community">
      <nav className="rocketHeroNav" aria-label="Main navigation">
        <div className="rocketHeroBrand" aria-label="UpSprint.io">
          <span className="rocketHeroBrandMark" aria-hidden="true" />
          <span>UpSprint.io</span>
        </div>
        <div className="rocketHeroNavNote">A better way to show up</div>
      </nav>

      <main className="rocketHeroMain">
        <div className="rocketHeroCopy">
          <p className="rocketHeroEyebrow">Your daily launchpad</p>
          <h1>
            Do you struggle
            <br />
            to be <em>productive?</em>
          </h1>
          <p className="rocketHeroLead">
            <strong>UpSprint is your vehicle for change.</strong>{" "}
            A virtual community to help you focus and execute every. single. day.
          </p>
          <div className="rocketHeroCtaRow">
            <button
              className="rocketHeroCta"
              type="button"
              onClick={() => setStarted(true)}
              aria-label="Sign up for your free trial"
            >
              {started ? "You’re on the list" : "Sign up for your free trial"}
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <path d="M3.75 9h10.5M9.75 4.5 14.25 9l-4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className="rocketHeroSignal"><span /> People are focusing now</div>
          </div>
          <p className="rocketHeroTrust">7 days free · No card to start · Cancel anytime</p>
        </div>

        <div className="rocketHeroVisual" aria-hidden="true">
          <img src="/__mockup/images/upsprint-rocket.jpg" alt="" />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "50%",
              top: "35%",
              zIndex: 2,
              color: "#c94735",
              fontFamily: "'Space Grotesk', sans-serif",
               fontSize: "clamp(15px, 2.2vw, 24px)",
              fontWeight: 700,
               letterSpacing: "0.1em",
              lineHeight: 1,
               opacity: 0.94,
               padding: "0.42em 0.2em",
               backgroundColor: "rgba(251, 252, 248, 0.7)",
               border: "1px solid rgba(201, 71, 53, 0.32)",
               borderRadius: "999px",
               boxShadow: "0 3px 10px rgba(24, 35, 33, 0.08)",
               textShadow: "0 1px 0 rgba(251, 252, 248, 0.8)",
              textTransform: "uppercase",
              writingMode: "vertical-rl",
              transform: "translateX(-50%) rotate(180deg)",
            }}
          >
            UpSprint
          </div>
        </div>

        <footer className="rocketHeroFooter">
          <span>EST. FOR PEOPLE WHO WANT TO FINISH</span>
          <span>01 / 01</span>
        </footer>
      </main>
    </section>
  );
}

export default RocketHero;