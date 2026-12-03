import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import { inviteRedirectTarget } from "../business/businessRouting";
import { BrandText } from "../Logo";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Magic-link team invite landing page at /teams/accept/:token
// Behavior:
//   1. On mount, look up the invite (public endpoint) to render the team name.
//   2. Immediately POST /api/teams/invite/{token}/magic-accept (no auth required).
//      The backend will:
//        - create a new passwordless user, or require existing users to sign in
//        - attach them to the team
//        - return a JWT to log them in
//   3. Store the JWT, then redirect to /team (admin) or /app (member).
// Falls back to a visible button if the auto-accept fails.
const AcceptInvitePage = ({ user, onSignIn }) => {
  const { token } = useParams();
  const navigate = useNavigate();
  const isFultonGraceExperience = isFultonGraceHost();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("loading"); // loading | accepting | done | error
  const [destination, setDestination] = useState("/app");

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      // 1. Look up invite for the team-name display.
      try {
        const r = await fetch(`${API_URL}/api/teams/invite/${token}`);
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
        if (cancelled) return;
        setInvite(data);
        if (data.status === "accepted") {
          setError("This invite was already accepted. Sign in with the email that accepted it.");
          setPhase("error");
          return;
        }
        if (data.expired) {
          setError("This invite has expired. Ask your team lead to resend it.");
          setPhase("error");
          return;
        }
      } catch (e) {
        if (!cancelled) {
          setError(e.message || "Invite not found.");
          setPhase("error");
        }
        return;
      }

      // Existing members accept with their normal authenticated session.
      setPhase("accepting");
      try {
        const authToken = localStorage.getItem("ultradia-token");
        const endpoint = authToken || user ? "accept" : "magic-accept";
        const r = await fetch(`${API_URL}/api/teams/invite/${token}/${endpoint}`, {
          method: "POST",
          credentials: "include",
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
        if (cancelled) return;

        // 3. Drop the JWT in localStorage and bounce to the app.
        if (data.auth_token) {
          localStorage.setItem("ultradia-token", data.auth_token);
        }
        const accountUser = data.user || data.account || data;
        const nextDestination = inviteRedirectTarget(accountUser);
        setDestination(nextDestination);
        setPhase("done");
        // brief celebration, then route
        setTimeout(() => {
          // Force a hard navigation so App.js refetches profile and picks up
          // the new team_id (avoids stale React state).
           window.location.href = nextDestination;
        }, 1600);
      } catch (e) {
        if (!cancelled) {
          setError(e.message || "Could not accept invite.");
          setPhase("error");
        }
      }
    };

    run();
    return () => { cancelled = true; };
  }, [token]);

  return (
    <div className="theme-app-warm bg-[var(--bg-primary)] min-h-screen font-body text-[var(--ink)]">
      <UltradiaNav user={user} onSignIn={onSignIn} />
      <section className="px-6 lg:px-10 pt-20 pb-24 max-w-2xl mx-auto" data-testid="accept-invite-page">
        {phase === "loading" && <p className="text-[var(--text-secondary)] text-base">Looking up your invite…</p>}

        {phase === "accepting" && (
          <div data-testid="accept-invite-accepting">
            <img src={isFultonGraceExperience ? "/brands/fulton-grace-icon.png" : "/upsprint-logo-red-dots.svg"} alt="" className="h-16 w-16 mb-8 animate-pulse" />
            <h1 className="text-3xl sm:text-4xl font-display font-semibold text-[var(--ink)]">
              Setting up your seat in <span className="text-app-action">{invite?.team_name}</span>…
            </h1>
            <p className="mt-5 text-[var(--text-secondary)] text-base leading-[1.7]">
              One moment. Creating your account and attaching you to the team.
            </p>
          </div>
        )}

        {phase === "done" && (
          <div data-testid="accept-invite-success">
            <img src={isFultonGraceExperience ? "/brands/fulton-grace-icon.png" : "/upsprint-logo-red-dots.svg"} alt="" className="h-16 w-16 mb-8" />
            <h1 className="text-3xl sm:text-4xl font-display font-semibold text-[var(--ink)]">
              Welcome to <span className="text-app-action">{invite?.team_name}</span>.
            </h1>
            <p className="mt-5 text-[var(--text-secondary)] text-base leading-[1.7]">
              You're in. Taking you to {destination === "/app" ? "your workspace" : destination === "/business/setup" ? "business setup" : "the business dashboard"}…
            </p>
          </div>
        )}

        {phase === "error" && (
          <div data-testid="accept-invite-error">
            <h1 className="text-3xl sm:text-4xl font-display font-semibold text-[var(--ink)]">
              Sign in to continue.
            </h1>
            <p className="mt-4 text-[var(--text-secondary)] text-base leading-[1.7]" data-testid="accept-invite-error-msg">
              {error}
            </p>
            <p className="mt-6 text-[var(--text-secondary)] text-sm">
              If you think this is a mistake, ask the person who invited you to send a new link.
            </p>
            <button
              onClick={() => navigate(`/auth?mode=login&redirect=${encodeURIComponent(`/teams/accept/${token}`)}`)}
              className="mt-6 px-6 py-3 rounded-full bg-app-action text-white text-sm font-semibold"
              data-testid="accept-invite-signin-btn"
            >
              Sign in with your invited email
            </button>
            <button
              onClick={() => navigate("/")}
              className="mt-8 px-6 py-3 rounded-full border border-app-action text-app-action hover:bg-app-action hover:text-[var(--app-on-action)] text-sm font-semibold transition"
              data-testid="accept-invite-home-btn"
            >
              <BrandText>Back to UpSprint.io</BrandText>
            </button>
          </div>
        )}
      </section>
      <UltradiaFooter />
    </div>
  );
};

export default AcceptInvitePage;
