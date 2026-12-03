import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { authFetch } from "@/lib/queryClient";
import { SITE_BRANDS, siteBrandStyle } from "@/lib/siteBrand";
import SharedAuthBrandHeader from "@/components/shared/SharedAuthBrandHeader";
import { InlineError, Stage1Button } from "@/components/shared/Stage1Components";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

export default function MentorInvitePage({ user, onUserRefresh }) {
  const { token } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState("loading");
  const [invite, setInvite] = useState(null);
  const [acceptState, setAcceptState] = useState("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/oneday/mentor-invites/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || "That invitation is no longer available.");
        return data;
      })
      .then((data) => { if (active) { setInvite(data); setStatus(data.valid === false ? "invalid" : "ready"); } })
      .catch((err) => { if (active) { setError(err.message); setStatus("invalid"); } });
    return () => { active = false; };
  }, [token]);

  const mentorPath = useMemo(() => `/mentor/${encodeURIComponent(token)}`, [token]);
  const signIn = () => navigate(`/auth?mode=login&redirect=${encodeURIComponent(mentorPath)}`);
  const accept = async () => {
    setAcceptState("loading");
    setError("");
    try {
      const result = await authFetch(`/api/oneday/mentor-invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
      if (result?.ok || result?.already_accepted) {
        setAcceptState("success");
        if (onUserRefresh) await onUserRefresh();
        navigate("/oneday", { replace: true });
      } else {
        throw new Error("This invitation could not be accepted.");
      }
    } catch (err) {
      setError(err.message || "This invitation could not be accepted.");
      setAcceptState("error");
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]" style={siteBrandStyle(SITE_BRANDS.oneday)}>
      <SharedAuthBrandHeader brandOverride={SITE_BRANDS.oneday} />
      <main className="px-6 py-8 sm:px-8">
        <div className="mx-auto w-full max-w-[640px]">
          <p className="text-sm text-[var(--ink-2)]">Private invitation</p>
          <section className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-8" aria-labelledby="mentor-invite-title">
            {status === "loading" && (
              <div data-testid="mentor-invite-loading" className="space-y-4" aria-label="Loading invitation">
                <div className="h-4 w-28 rounded bg-[var(--paper)]" />
                <div className="h-8 w-3/4 rounded bg-[var(--paper)]" />
                <div className="h-20 rounded-xl bg-[var(--paper)]" />
              </div>
            )}
            {status === "invalid" && (
              <>
                <InlineError>Invitation unavailable</InlineError>
                <h1 id="mentor-invite-title" className="mt-3 font-display text-[28px] font-semibold leading-[34px] tracking-[-0.025em]">This link has closed.</h1>
                <p className="mt-3 text-sm leading-5 text-[var(--ink-2)]">{error || "Ask your OneDay contact for a new invitation."}</p>
                <Stage1Button type="button" variant="secondary" onClick={() => navigate("/")} className="mt-6">
                  Return home
                </Stage1Button>
              </>
            )}
            {status === "ready" && (
              <>
                <p className="text-sm font-medium text-[var(--app-action)]">You’re invited</p>
                <h1 id="mentor-invite-title" className="mt-3 font-display text-[28px] font-semibold leading-[34px] tracking-[-0.025em]">Join as a mentor.</h1>
                <p className="mt-3 text-sm leading-5 text-[var(--ink-2)]">
                  This invitation is valid{invite?.expires_at ? ` through ${dateLabel(invite.expires_at)}` : ""}. Sign in first so we can verify your account before granting access.
                </p>
                {error && <InlineError className="mt-4">{error}</InlineError>}
                {user ? (
                  <Stage1Button
                    type="button"
                    variant="primary"
                    onClick={accept}
                    disabled={acceptState === "loading"}
                    className="mt-6 w-full"
                  >
                    {acceptState === "loading" ? "Checking invitation…" : "Accept mentor invitation"}
                  </Stage1Button>
                ) : (
                  <Stage1Button type="button" variant="primary" onClick={signIn} className="mt-6 w-full">
                    Sign in to continue
                  </Stage1Button>
                )}
                <p className="mt-4 text-center text-sm leading-5 text-[var(--ink-2)]">
                  Possessing this link does not grant access. We’ll confirm your signed-in account when you accept.
                </p>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
