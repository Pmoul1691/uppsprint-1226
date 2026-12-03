import { useEffect } from "react";
import { useParams } from "react-router-dom";

// Personal invite codes have their own path so they never compete with Room
// links at /join/:roomId. A full page load lets the app store the ?ref= code
// the same way the server's /r/<code> links do.
export default function ReferralJoinRedirect() {
  const { referralCode = "" } = useParams();
  useEffect(() => {
    const code = encodeURIComponent(String(referralCode).trim().slice(0, 64));
    window.location.replace(code ? `/auth?mode=signup&ref=${code}` : "/auth?mode=signup");
  }, [referralCode]);
  return <div className="min-h-screen bg-[var(--bg-primary)]" />;
}
