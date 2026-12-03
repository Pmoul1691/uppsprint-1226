import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import FultonGraceEmailEntry from "@/components/FultonGraceEmailEntry";
import useFultonGraceMembership from "@/hooks/useFultonGraceMembership";
import { ArrowRight, KeyRound } from "lucide-react";
import { authFetch } from "@/lib/queryClient";
import { FultonGraceLoading, FultonGraceAccessError } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import PartnerRoleChoice from "./PartnerRoleChoice";
import { isBrokerageProgram, normalizePartnerCodePrefix, readPartnerRole, rememberPartnerRole } from "./partnerProgramUtils";
import { PoweredByUpSprint } from "@/components/PartnerAttribution";
import SiteBrandIdentity from "@/components/shared/SiteBrandIdentity";
import { brandForOrganization, siteBrandStyle } from "@/lib/siteBrand";
import { useSiteBrand } from "@/context/SiteBrandContext";

const pendingKey = "upsprint-partner-code";
export const rememberPartnerCode = (code) => { try { localStorage.setItem(pendingKey, code); } catch (_) {} };

export default function PartnerJoinPage(props) {
  const location = useLocation();
  const fulton = isFultonGraceHost() || new URLSearchParams(location.search).get("program") === "fulton-grace";
  const access = useFultonGraceMembership(props.user, fulton);
  if (fulton) {
    if (access.status === "loading") return <FultonGraceLoading />;
    if (access.status === "error") return <FultonGraceAccessError onRetry={access.retry} />;
    if (access.status === "member") return <Navigate to={isFultonGraceHost() ? "/" : "/app"} replace />;
    return <FultonGraceEmailEntry {...props} />;
  }
  return <CodePartnerJoinPage {...props} />;
}

function CodePartnerJoinPage({ user, onUserRefresh }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isFultonGraceDedicatedHost = isFultonGraceHost();
  const programContext = new URLSearchParams(location.search).get("program");
  const returnTo = `/join${location.search || ""}`;
  const [code, setCode] = useState(() => { try { return localStorage.getItem(pendingKey) || ""; } catch (_) { return ""; } });
  const [role, setRole] = useState(readPartnerRole);
  const [state, setState] = useState("idle");
  const [error, setError] = useState("");
  const [org, setOrg] = useState(null);
  const partnerOrg = org;
  const brokerage = isBrokerageProgram(partnerOrg);
  const orgName = partnerOrg?.name || "your organization";
  const memberLabel = partnerOrg?.labels?.member || "Agent";
  const siteBrand = brandForOrganization(partnerOrg, useSiteBrand());
  const brandStyle = siteBrandStyle(siteBrand);

  useEffect(() => {
    let current = true;
    setOrg(null);
    if (!programContext) return () => { current = false; };
    const backend = process.env.REACT_APP_BACKEND_URL || "";
    fetch(`${backend}/api/partner-organizations/slug/${encodeURIComponent(programContext)}`)
      .then((response) => {
        if (!response.ok) throw new Error("Public organization metadata unavailable");
        return response.json();
      })
      .then((publicOrg) => { if (current) setOrg(publicOrg); })
      .catch(() => { if (current) setOrg(null); });
    return () => { current = false; };
  }, [programContext]);

  useEffect(() => {
    if (!user) return;
    try {
      const pending = localStorage.getItem(pendingKey);
      if (pending && !code) setCode(pending);
    } catch (_) {}
  }, [user, code]);

  const goAuth = () => {
    rememberPartnerCode(code.trim());
    rememberPartnerRole(role);
    navigate(`/auth?mode=login&redirect=${encodeURIComponent(returnTo)}`);
  };

  const redeem = async (event) => {
    event.preventDefault();
    if (!code.trim()) return;
    setState("loading");
    setError("");
    try {
      const prefix = programContext || "";
      const result = await authFetch("/api/partner-organizations/codes/redeem", {
        method: "POST",
        body: JSON.stringify({ code: normalizePartnerCodePrefix(code, prefix) }),
      });
      try { localStorage.removeItem(pendingKey); } catch (_) {}
      await onUserRefresh?.();
      if (!result.slug) throw new Error("The organization response did not include a slug.");
      // Reload the dedicated host so its canonical membership gate rechecks
      // the newly redeemed membership instead of reusing a nonmember result.
      if (isFultonGraceDedicatedHost && result.program_style === "brokerage") window.location.assign("/");
      else if (result.program_style === "brokerage") navigate("/app", { replace: true });
      else navigate(`/program/${result.slug}`, { replace: true });
    } catch {
      setState("error");
      setError("That code is invalid, expired, or has reached its monthly limit.");
    } finally {
      setState((value) => value === "loading" ? "idle" : value);
    }
  };

  const BrandMark = () => <SiteBrandIdentity brandOverride={siteBrand} />;

  if (!user) return (
    <main className="partner-surface min-h-[100dvh] px-4 py-8 sm:px-8" style={brandStyle}>
      <div className="mx-auto max-w-xl">
        <BrandMark />
        <div className="mt-16 rounded-[1.35rem] border border-[var(--border-light)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)]">
          <h1 className="font-display text-3xl font-semibold">Sign in to join your program.</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">
            {brokerage ? `Your ${orgName} access code is saved on this device, so you will not need to type it again.` : "Your code is saved on this device, so you will not need to type it again."}
          </p>
          <PartnerRoleChoice value={role} onChange={setRole} org={partnerOrg} />
          <button data-testid="button-sign-in-to-join" disabled={!role} onClick={goAuth} className={`mt-6 flex w-full items-center justify-center gap-2 rounded-full ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} px-5 py-3.5 text-sm font-semibold text-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50`}>
            Sign in <ArrowRight size={16} />
          </button>
        </div>
        {programContext && <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-0 right-0 z-10 flex justify-center"><PoweredByUpSprint className="text-[10px]" /></div>}
      </div>
    </main>
  );

  return (
    <main className="partner-surface min-h-[100dvh] px-4 py-8 sm:px-8" style={brandStyle}>
      <div className="mx-auto max-w-xl">
        <BrandMark />
        <p className="mt-12 text-sm font-semibold text-[var(--accent)]">Partner access</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-[-.05em]">Enter your organization code.</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">
          {brokerage ? `Use the access code shared by ${orgName} leadership.` : "Use the monthly code shared by your organization."}
        </p>
        <form onSubmit={redeem} className="mt-8 rounded-[1.35rem] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-7">
          <label htmlFor="partner-code" className="flex items-center gap-2 text-sm font-semibold"><KeyRound size={17} className="text-[var(--accent)]" /> Organization code</label>
          <input id="partner-code" data-testid="input-partner-code" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="organization-member-..." className="mt-3 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-4 py-4 font-mono text-sm outline-none focus:border-[var(--accent)]" />
          <PartnerRoleChoice value={role} onChange={setRole} org={partnerOrg} />
          <button data-testid="button-redeem-partner-code" disabled={!code.trim() || !role || state === "loading"} className={`mt-4 flex w-full items-center justify-center gap-2 rounded-full ${brokerage ? "bg-[var(--accent)]" : "bg-[var(--ink)]"} px-5 py-3.5 text-sm font-semibold text-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50`}>
            {state === "loading" ? "Checking code…" : `Join ${brokerage ? memberLabel.toLowerCase() : "program"}`} <ArrowRight size={16} />
          </button>
          {error && <p role="alert" className="mt-4 text-sm text-[var(--status-error)]">{error}</p>}
        </form>
        {programContext && <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-0 right-0 z-10 flex justify-center"><PoweredByUpSprint className="text-[10px]" /></div>}
      </div>
    </main>
  );
}
