import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authFetch } from "@/lib/queryClient";
import PublicEntryTemplate from "@/components/shared/PublicEntryTemplate";
import { SITE_BRANDS } from "@/lib/siteBrand";
import { SIGNED_OUT_HOME_HERO } from "@/components/shared/sharedEntryContent";

export default function OneDayEntryPage({ user, onUserRefresh }) {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const userId = user?.user_id || user?.id;
  const activeUserId = useRef(userId);
  const effectiveMember = user?.oneday_cohort_member === true;

  useEffect(() => {
    activeUserId.current = userId;
    setError("");
    setJoining(false);
  }, [userId]);

  useEffect(() => {
    if (effectiveMember) navigate("/oneday", { replace: true });
  }, [effectiveMember, navigate]);

  const goToAuth = (mode) => navigate(`/auth?mode=${mode}&redirect=${encodeURIComponent("/oneday")}`);
  const join = async () => {
    if (!userId || joining) return;
    const joiningUserId = userId;
    setError("");
    setJoining(true);
    try {
      await authFetch("/api/oneday/join", { method: "POST" });
      if (activeUserId.current !== joiningUserId) return;
      const refreshed = await onUserRefresh?.();
      if (activeUserId.current !== joiningUserId) return;
      if (!refreshed?.oneday_cohort_member) throw new Error("refresh");
    } catch {
      if (activeUserId.current === joiningUserId) setError("We couldn't open OneDay yet. Please try again.");
    } finally {
      if (activeUserId.current === joiningUserId) setJoining(false);
    }
  };
  const handleAction = () => user ? join() : goToAuth("signup");

  return (
    <PublicEntryTemplate
      contentKey="oneday"
      heroCopy={!user ? SIGNED_OUT_HOME_HERO : undefined}
      brandOverride={SITE_BRANDS.oneday}
      actionLabel={user ? "Join OneDay" : undefined}
      onAction={handleAction}
      onRetry={join}
      actionBusy={joining}
      actionError={error}
      busyLabel="Opening your OneDay workspace..."
      actionTestId={user ? "oneday-join" : "oneday-access-create-account"}
      retryTestId="oneday-join-retry"
      retryLabel="Try again"
      pageTestId="oneday-entry"
      actionSectionId="oneday-access"
      actionSectionTestId="oneday-access-section"
      signInDestination={!user ? `/auth?mode=signin&redirect=${encodeURIComponent("/oneday")}` : null}
      signInLabel="Sign in"
      signInTestId="nav-signin-btn"
    />
  );
}
