import { useState, useEffect, useLayoutEffect, useCallback, useRef, Suspense as ReactSuspense } from "react";
import { SiteBrandProvider, useSiteBrand, useSiteTheme } from "@/context/SiteBrandContext";
import { Routes, Route, useNavigate, useLocation, Navigate } from "react-router-dom";
import "@/App.css";
import { isSoberFoundersHost, SOBER_FOUNDERS_PATH } from "@/lib/soberFounders";
import { applyFultonGraceDocumentMetadata, applyFultonGraceEntryName, fultonGraceGateDecision, fultonGraceRootDecision, isFultonGraceAuthHandoffPath, isFultonGraceEntryPath, isFultonGraceHost, isFultonGraceProgramPath } from "@/lib/fultonGraceHost";
import useFultonGraceMembership from "@/hooks/useFultonGraceMembership";
import { FultonGraceAccessError, FultonGraceLoading, FultonGraceNotFound } from "@/components/FultonGraceBrand";
import { setUserContext } from "@/sentry";
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import analytics, { captureUtmParams, captureReferralCode } from "@/utils/analytics";
import { queryClient } from "@/lib/queryClient";
import { requiresWorkspaceSubscription } from "@/lib/planAccess";
import { identifyOpinlyUser } from "@/lib/opinly";
import {
  ADVANCED_DESTINATIONS,
  advancedDestinationLoginPath,
} from "@/utils/advancedDestinations";

// Lazy-loaded public pages (code-split for performance)
import { isMarketingPath } from "@/utils/marketingRoutes";
const WhyUltradiaPage = lazyWithRetry(() => import("@/components/WhyUltradiaPage"));
const FAQPage = lazyWithRetry(() => import("@/components/FAQPage"));
const FeaturesPage = lazyWithRetry(() => import("@/components/FeaturesPage"));
const IntegrationsPage = lazyWithRetry(() => import("@/components/IntegrationsPage"));
const PrivacyPolicy = lazyWithRetry(() => import("@/components/PrivacyPolicy"));
const TermsOfService = lazyWithRetry(() => import("@/components/TermsOfService"));
const SmsOptInPage = lazyWithRetry(() => import("@/components/SmsOptInPage"));
const BookDownloadPage = lazyWithRetry(() => import("@/components/BookDownloadPage"));
const CollaborativeAccountabilityPage = lazyWithRetry(() => import("@/components/CollaborativeAccountabilityPage"));
const UltradianRhythmPage = lazyWithRetry(() => import("@/components/UltradianRhythmPage"));
const TeamAccountabilitySoftwarePage = lazyWithRetry(() => import("@/components/TeamAccountabilitySoftwarePage"));
const ComparisonPage = lazyWithRetry(() => import("@/components/ComparisonPage"));
const SeoLandingPage = lazyWithRetry(() => import("@/components/SeoLandingPage"));
const BodyDoublingAdhdPage = lazyWithRetry(() => import("@/components/BodyDoublingAdhdPage"));
const BestBodyDoublingAppsPage = lazyWithRetry(() => import("@/components/BestBodyDoublingAppsPage"));
const WhatIsVirtualCoworkingPage = lazyWithRetry(() => import("@/components/WhatIsVirtualCoworkingPage"));
const BlogIndex = lazyWithRetry(() => import("@/components/blog/BlogIndex"));
const ArticleLayout = lazyWithRetry(() => import("@/components/blog/ArticleLayout"));
// Auth + subscription flows are only hit on /auth* and /subscription/* routes, lazy.
const AuthPage = lazyWithRetry(() => import("@/components/AuthPage"));
const ReferralJoinRedirect = lazyWithRetry(() => import("@/components/ReferralJoinRedirect"));
const AuthCallback = lazyWithRetry(() => import("@/components/AuthCallback"));
const McpAuthorizePage = lazyWithRetry(() => import("@/components/McpAuthorizePage"));
const SubscriptionSuccess = lazyWithRetry(() => import("@/components/SubscriptionSuccess"));
const SubscriptionCancel = lazyWithRetry(() => import("@/components/SubscriptionCancel"));
const PickPlanPage = lazyWithRetry(() => import("@/components/PickPlanPage"));
import JoinIntentHandler from "@/components/JoinIntentHandler";
import { Toaster, toast } from "@/components/ui/sonner";

// Lazy-loaded authenticated components (only loaded after login)
const DemoPreview = lazyWithRetry(() => import("@/components/DemoPreview"));
const FultonGraceDemo = lazyWithRetry(() => import("@/components/fultonGraceDemo/FultonGraceDemo"));
const AppShell = lazyWithRetry(() => import("@/components/AppShell"));
const CirclesPage = lazyWithRetry(() => import("@/components/community/CirclesPage"));
const PublicCirclesPage = lazyWithRetry(() => import("@/components/PublicCirclesPage"));
const CoachLogin = lazyWithRetry(() => import("@/components/coach/CoachLogin"));
const CoachDashboard = lazyWithRetry(() => import("@/components/coach/CoachDashboard"));
const WeeklyCoachingPage = lazyWithRetry(() => import("@/components/coaching/WeeklyCoachingPage"));
const GroupSpacesPage = lazyWithRetry(() => import("@/components/groups/GroupSpacesPage"));
const SoberFoundersLandingPage = lazyWithRetry(() => import("@/components/groups/SoberFoundersLandingPage"));
const AdminPage = lazyWithRetry(() => import("@/pages/AdminPage"));
const AboutPage = lazyWithRetry(() => import("@/components/ultradia/AboutPage"));
const MethodPage = lazyWithRetry(() => import("@/components/ultradia/MethodPage"));
const SciencePage = lazyWithRetry(() => import("@/components/ultradia/SciencePage"));
const HowItWorksPage = lazyWithRetry(() => import("@/components/ultradia/HowItWorksPage"));
import PageSkeleton from "@/components/skeletons/PageSkeleton";
import CreateRoomNowButton from "@/components/CreateRoomNowButton";
import { AppWarmContext } from "@/context/AppWarmContext";
import { ActiveTabContext } from "@/context/ActiveTabContext";
import NotFoundPage from "@/components/NotFoundPage";
import MentorInvitePage from "@/pages/MentorInvitePage";
import OneDayEntryPage from "@/pages/OneDayEntryPage";
const RoutePrefetcher = lazyWithRetry(() => import("@/components/RoutePrefetcher"));
const MagicLinkLandingPage = lazyWithRetry(() => import("@/components/MagicLinkLandingPage"));
const PricingPage = lazyWithRetry(() => import("@/components/ultradia/PricingPage"));
const LandingPage = lazyWithRetry(() => import("@/components/LandingPage"));
const AcceptInvitePage = lazyWithRetry(() => import("@/components/ultradia/AcceptInvitePage"));
const TeamDashboardPage = lazyWithRetry(() => import("@/components/ultradia/TeamDashboardPage"));
const RoomJoinPage = lazyWithRetry(() => import("@/components/RoomJoinPage"));
const RoomsMarketplacePage = lazyWithRetry(() => import("@/components/RoomsMarketplacePage"));
const PublicWorkLogPage = lazyWithRetry(() => import("@/components/ultradia/PublicWorkLogPage"));
const SprintRecapWatcher = lazyWithRetry(() => import("@/components/SprintRecapModal").then(m => ({ default: m.SprintRecapWatcher })));
const CommunityPage = lazyWithRetry(() => import("@/components/CommunityPage"));
// Dashboard-internal modals + widgets, lazy so they don't ship in the landing bundle.
const FloatingTimer = lazyWithRetry(() => import("@/components/FloatingTimer"));
const SprintSuggestionToast = lazyWithRetry(() => import("@/components/SprintSuggestionToast"));
import { TimerProvider } from "@/context/TimerContext";
import { RoomTaskSelectionProvider } from "@/context/RoomTaskSelectionContext";
import { clearSprintCheckpoint } from "@/context/sprintPersistence";
import { SprintProgramProvider, useSprintProgram } from "@/context/SprintProgramContext";
import { SprintRoomProvider } from "@/contexts/SprintRoomContext";
import { PromptQueueProvider, usePromptSlot } from "@/context/PromptQueueContext";
import { useFeatureFlag, ONE_SCREEN_TODAY } from "@/lib/featureFlags";
import { shouldRequireBusinessSetup } from "@/components/business/businessRouting";
const BusinessSetupPage = lazyWithRetry(() => import("@/components/business/BusinessSetupPage"));
const BusinessDashboardPage = lazyWithRetry(() => import("@/components/business/BusinessDashboardPage"));
import PartnerProgramPage from "@/pages/PartnerProgramPage";
import PartnerJoinPage from "@/pages/PartnerJoinPage";
import PlatformPartnerProgramsPage from "@/pages/PlatformPartnerProgramsPage";
import PartnerProgramsPage from "@/pages/PartnerProgramsPage";

import { handleSessionExpiry } from "@/utils/session-handler";
import { restoreBrowserSession } from "@/utils/restoreBrowserSession";

// Extracted dashboard components
import { UltradiaLogo } from "@/components/dashboard/TimerRing";
import { BrandText } from "@/components/Logo";
import { PoweredByUpSprint } from "@/components/PartnerAttribution";


// ======
// AUTH & LOGIN COMPONENTS
// ======

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

function PartnerHostStatus({ notFound = false }) {
  const { displayName: name, logo } = useSiteBrand();
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-[var(--canvas)] px-6 py-8 text-center text-[var(--ink)]">
      <img src={logo} alt={name} className="h-12 w-auto max-w-[240px] object-contain" />
      <div>
        <h1 className="font-display text-2xl font-semibold">{notFound ? "Page not found" : `Loading ${name}…`}</h1>
        {notFound && <a href="/" className="mt-3 inline-block text-sm underline underline-offset-4">Return to {name}</a>}
      </div>
      <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-0 right-0 flex justify-center">
        <PoweredByUpSprint />
      </div>
    </main>
  );
}

function Suspense({ fallback, ...props }) {
  return <ReactSuspense fallback={fallback === null ? null : <PartnerHostStatus />} {...props} />;
}

// ======
// MAIN APP
// ======


// Main App Component with Routing
function UpSprintApp() {
  const navigate = useNavigate();
  const location = useLocation();
  const isFultonGraceDedicatedHost = isFultonGraceHost();
  const isFultonGraceEntryRoute = isFultonGraceEntryPath(location.pathname, location.search);
  const isFultonGraceEntry = isFultonGraceDedicatedHost || isFultonGraceEntryRoute;
  
  // Theme state - Default to light mode
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('ultradia-dark-mode');
    return saved === 'true'; // Will be false if not set
  });
  useSiteTheme(isDarkMode);
  
  // Auth state
  const [user, setUser] = useState(null);
  // One-screen Today (flag): every automatic prompt waits its turn in one queue.
  const oneScreenToday = useFeatureFlag(ONE_SCREEN_TODAY, String(user?.user_id || user?.id || ''));
  const [authLoading, setAuthLoading] = useState(true);
  const fultonGraceAccess = useFultonGraceMembership(user, isFultonGraceEntry);
  const showMemberTools = !isFultonGraceEntry || fultonGraceAccess.status === "member";
  // Mirrors the light member theme so root-level floaters and toasts inherit it.
  const [appShellWarm, setAppShellWarm] = useState(false);
  // Mirrors the AppShell's current tab NAME (null outside the AppShell) so root
  // floaters can react to it: FloatingTimer hides on Focus (full timer card is
  // already on screen) and lifts above the mobile bottom nav on AppShell tabs.
  const [appShellTab, setAppShellTab] = useState(null);
  
  // Capture UTM params once on landing so attribution survives through signup.
  useEffect(() => {
    captureUtmParams();
    captureReferralCode();
    // Magic-link new signups: the backend bootstrap page stashes this flag
    // before redirecting here. Read-and-clear so the event fires exactly once.
    try {
      if (localStorage.getItem('ultradia_new_ml_signup') === '1') {
        localStorage.removeItem('ultradia_new_ml_signup');
        try {
          sessionStorage.setItem('upsprint-stage1-new-member', '1');
          sessionStorage.removeItem('upsprint-stage1-guide-seen');
        } catch (_) {}
        analytics.accountCreated({ source: 'magic_link', plan: 'free' });
        analytics.closeConvertLead({ source: 'magic_link' });
      }
    } catch (e) { /* storage unavailable */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist dark mode
  useEffect(() => {
    localStorage.setItem('ultradia-dark-mode', isDarkMode);
  }, [isDarkMode]);
  
  // Check auth on mount
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const userData = await restoreBrowserSession(API_URL);
        if (userData) setUser(userData);
      } catch (err) {
        console.error('Auth check failed:', err);
      }
      
      setAuthLoading(false);
    };
    
    checkAuth();
  }, []);

  // Link Opinly's anonymous content journey to the authenticated member after
  // the pixel has recorded its first page view.
  useEffect(() => identifyOpinlyUser(user), [user]);

  // Capture a promo code from the URL on first load so it survives until the user
  // signs up. This covers every entry point, including landing on the home page via
  // an email link like /?code=Beta26, not just /auth?code= (which AuthPage handles).
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = (params.get('code') || params.get('promo') || '').trim().toUpperCase();
      if (code) localStorage.setItem('ultradia-promo-code', code);
    } catch (e) { /* ignore */ }
  }, []);

  // Redeem a promo code (e.g. BETA26) once the user is authenticated. The code is
  // carried via ?promo= in the URL (cross-device magic links) or localStorage
  // (same-browser Google / magic-link). Idempotent on the backend; best-effort.
  const promoRedeemDone = useRef(false);
  useEffect(() => {
    if (!user || promoRedeemDone.current) return;
    const params = new URLSearchParams(window.location.search);
    const urlCode = (params.get('promo') || '').trim();
    let lsCode = '';
    try { lsCode = (localStorage.getItem('ultradia-promo-code') || '').trim(); } catch (e) { /* ignore */ }
    const code = urlCode || lsCode;
    if (!code) return;
    promoRedeemDone.current = true;

    (async () => {
      const token = localStorage.getItem('ultradia-token');
      let clearStored = false;
      try {
        const res = await fetch(`${API_URL}/api/promo/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          credentials: 'include',
          body: JSON.stringify({ code }),
        });
        if (res.ok) {
          clearStored = true;
          const data = await res.json().catch(() => ({}));
          // Refresh the user so the granted trial is reflected app-wide.
          try {
            const meRes = await fetch(`${API_URL}/api/auth/me`, {
              headers: token ? { Authorization: `Bearer ${token}` } : {},
              credentials: 'include',
            });
            if (meRes.ok) setUser(await meRes.json());
          } catch (e) { /* ignore */ }
          if (!data.already_redeemed) {
            toast.success(data.message || <BrandText>6 months free. Welcome to UpSprint.io!</BrandText>);
          }
        } else if (res.status >= 400 && res.status < 500) {
          // Definitive rejection (invalid / expired / already subscribed), don't retry.
          clearStored = true;
        } else {
          // Transient server error, keep the code so we retry on next load.
          promoRedeemDone.current = false;
          toast.error(<BrandText>Couldn't apply your promo code. We'll try again next time you open UpSprint.io.</BrandText>);
        }
      } catch (err) {
        // Network error, keep the code so we retry on next load.
        promoRedeemDone.current = false;
        toast.error("Couldn't apply your promo code. Check your connection and reload.");
      } finally {
        // Only discard the code once it's been redeemed or definitively rejected.
        if (clearStored) {
          try { localStorage.removeItem('ultradia-promo-code'); } catch (e) { /* ignore */ }
          if (urlCode) {
            params.delete('promo');
            const qs = params.toString();
            window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
          }
        }
      }
    })();
  }, [user]);

  // App-wide presence heartbeat, marks the user "online" so they appear in the
  // "Who's around" / partner-matchmaking panel while they have Upsprint open.
  // Pings on mount + every 45s while the tab is visible. Best-effort, silent.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const ping = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const token = localStorage.getItem('ultradia-token');
      if (!token) return;
      fetch(`${API_URL}/api/presence/heartbeat`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }).catch(() => {});
    };
    ping();
    const id = setInterval(() => { if (!cancelled) ping(); }, 45_000);
    return () => { cancelled = true; clearInterval(id); };
  }, [user]);
  
  // Onboarding state

  const applyAuthenticatedUser = useCallback((userData) => {
    setUser(userData);
    setUserContext(userData); // Track user in Sentry
  }, []);

  // Refresh access at trial expiry and when returning to the tab. The server
  // remains authoritative, including paid seats and OneDay exemptions.
  useEffect(() => {
    if (!user?.user_id) return;
    let disposed = false;
    const refresh = async () => {
      const token = localStorage.getItem('ultradia-token');
      try {
        const response = await fetch(`${API_URL}/api/auth/me`, {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (response.ok && !disposed) setUser(await response.json());
      } catch (_) { /* API gates still enforce access if refresh is unavailable. */ }
    };
    refresh();
    const interval = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [user?.user_id]);

  const handleLogin = (userData) => {
    applyAuthenticatedUser(userData);
    navigate('/app');
  };

  const refreshEffectiveUser = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/auth/me`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (res.ok) {
        const nextUser = await res.json();
        setUser(nextUser);
        setUserContext(nextUser);
        if (isFultonGraceDedicatedHost) fultonGraceAccess.retry();
        return nextUser;
      }
    } catch (e) { /* best effort; acceptance already succeeded */ }
    return null;
  };
  
  const handleLogout = async () => {
    try {
      await fetch(`${API_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('ultradia-token')}` },
        credentials: 'include'
      });
    } catch (err) {
      console.error('Logout failed:', err);
    }
    localStorage.removeItem('ultradia-token');
    try {
      const welcomeKey = `oneday-founders-opened:${user?.user_id || user?.id}`;
      sessionStorage.removeItem(welcomeKey);
      sessionStorage.removeItem(`sober-founders-room-opened:${user?.user_id || user?.id}`);
    } catch { /* Private browsing can make session storage unavailable. */ }
    clearSprintCheckpoint();
    // Drop all cached react-query data (profile stats, commitments, etc.) so a
    // subsequent login in the same SPA session can never momentarily serve the
    // previous user's account-scoped data from cache.
    queryClient.clear();
    setUser(null);
    setUserContext(null); // Clear user from Sentry
    navigate('/');
  };
  
  // Scope the public marketing theme to public pages only. The logged-in app
  // mounts its own Mist + Coral boundary. Applied before paint to avoid flash.
  useLayoutEffect(() => {
    const warm = isMarketingPath(location.pathname, !!user);
    document.documentElement.classList.toggle("theme-warm", warm);
  }, [location.pathname, user]);

  // /auth/me resolves canonical membership and deliberately clears this flag
  // for inactive records. Do not fall back to stale legacy role fields here.
  const isOneDayMember = user?.oneday_cohort_member === true;
  const isOneDayHost = typeof window !== 'undefined' && window.location.hostname === 'oneday.upsprint.io';

  // A card-free trial is seven days, not a permanent free workspace.
  // Keep account rights reachable and preserve authorized OneDay access.
  const renderAppShell = (extraProps = {}, { skipProfileCompletion = false } = {}) => {
    if (requiresWorkspaceSubscription(user, extraProps.initialTab)
      && !(isFultonGraceDedicatedHost && fultonGraceAccess.status === "member")) {
      return <Navigate to="/pick-plan" replace />;
    }
    const shell = (
      <AppShell
        user={user}
        onLogout={handleLogout}
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        partnerOrgOverride={isFultonGraceDedicatedHost ? fultonGraceAccess.organization : null}
        {...extraProps}
      />
    );
    // Profile enrichment is progressive and lives on the Profile page. Never
    // place a completion form between sign-in and the member's Today screen.
    return shell;
  };

  // Loading state
  if (isFultonGraceDedicatedHost && location.pathname === "/") {
    const rootDecision = fultonGraceRootDecision(authLoading, user, fultonGraceAccess.status);
    if (rootDecision === "loading") return <FultonGraceLoading message={authLoading ? "Preparing Fulton Grace Focus…" : "Checking your Fulton Grace Focus access…"} />;
    if (rootDecision === "error") return <FultonGraceAccessError onRetry={fultonGraceAccess.retry} />;
    if (rootDecision === "join") return <Navigate to="/join?program=fulton-grace" replace />;
    if (rootDecision === "program") {
      return <PartnerProgramPage user={null} slug="fulton-grace" dedicatedHost publicOnly />;
    }
  }
  if (isFultonGraceDedicatedHost && authLoading) {
    return <FultonGraceLoading message="Preparing Fulton Grace Focus…" />;
  }
  if (isFultonGraceDedicatedHost && location.pathname === "/join") {
    const joinParams = new URLSearchParams(location.search);
    const requestedProgram = joinParams.get("program");
    if (requestedProgram && requestedProgram !== "fulton-grace") {
      joinParams.set("program", "fulton-grace");
      return <Navigate to={`/join?${joinParams.toString()}`} replace />;
    }
  }
  const isAuthHandoffPath = isFultonGraceAuthHandoffPath(location.pathname);
  if (isFultonGraceDedicatedHost && user && location.pathname !== "/" && location.pathname !== "/join" && !isAuthHandoffPath) {
    const gate = fultonGraceGateDecision(user, fultonGraceAccess.status);
    if (gate === "loading") return <FultonGraceLoading message="Checking your Fulton Grace Focus access…" />;
    if (gate === "error") return <FultonGraceAccessError onRetry={fultonGraceAccess.retry} />;
    if (gate === "join") return <Navigate to="/join?program=fulton-grace" replace />;
  }
  if (authLoading) {
    return (
      <div className={`min-h-screen flex items-center justify-center bg-[var(--canvas)] text-[var(--ink)] ${isDarkMode ? 'theme-app-dark' : 'theme-app-warm'}`}>
        <div className="flex flex-col items-center gap-4">
          <UltradiaLogo />
          <p className={isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}>Loading...</p>
        </div>
      </div>
    );
  }
  
  return (
    <TimerProvider ownerId={user?.user_id || user?.id || null}>
    <RoomTaskSelectionProvider ownerId={user?.user_id || user?.id || null}>
      <SprintProgramProvider>
      <SprintRoomProvider isDarkMode={isDarkMode} userId={user?.user_id || user?.id || ''}>
      <PromptQueueProvider enabled={Boolean(user) && oneScreenToday} userId={String(user?.user_id || user?.id || '')}>
      <Toaster
        position="top-right"
        closeButton
        toastOptions={{
          unstyled: false,
          classNames: {
            toast: `${appShellWarm ? "theme-app-warm" : "theme-app-dark"} !bg-[var(--surface)] !border !border-[var(--border-light)] !text-[var(--ink)] !rounded-2xl !font-sans`,
            title: "!text-[var(--ink)] !font-sans !font-semibold",
            description: "!text-[var(--text-secondary)] !font-sans",
            actionButton: "!bg-[var(--ink)] !text-[var(--surface)] !rounded-full !font-sans",
            cancelButton: "!text-app-action !font-sans",
            closeButton: "!bg-[var(--section-tint)] !border-[var(--border-light)] !text-[var(--ink)]",
            success: "!border-app-action",
            error: "!border-[var(--status-error)]",
          },
        }}
      />
      <JoinIntentHandler user={user} />
      {/^user_fg_demo_(alex|jamie|taylor|morgan|leader)$/.test(user?.user_id || '') && (
        <aside className="border-b border-[var(--border-light)] bg-[var(--section-tint)] px-4 py-2 text-center text-xs text-[var(--ink)]" data-testid="fg-working-demo-banner">
          Fulton Grace Focus demo. Fictional sample accounts, real UpSprint workflow.{' '}
          <a className="underline" href="/demo/fulton-grace">Switch demo view</a>
        </aside>
      )}
      <Suspense fallback={null}>
        <RoutePrefetcher user={user} />
      </Suspense>
      <AppWarmContext.Provider value={setAppShellWarm}>
      <ActiveTabContext.Provider value={setAppShellTab}>
        <Suspense fallback={isFultonGraceDedicatedHost ? <FultonGraceLoading /> : <div className="min-h-screen bg-[var(--bg-primary)]" />}>
      <Routes>
      <Route 
        path="/" 
        element={
           isFultonGraceDedicatedHost ? (
             user ? renderAppShell({ initialTab: "Home" }) : (
               <PartnerProgramPage user={null} slug="fulton-grace" dedicatedHost />
             )
           ) : isSoberFoundersHost() ? (
             <SoberFoundersLandingPage user={user} />
           ) : isOneDayHost ? (
             <OneDayEntryPage user={user} onUserRefresh={refreshEffectiveUser} />
           ) : user ? (
            renderAppShell({ initialTab: 'Home' })
          ) : (
            <Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}>
              <LandingPage user={user} onGetStarted={() => navigate('/auth?mode=signup')} />
            </Suspense>
          )
        } 
      />
      <Route path="/sober-founders" element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : <SoberFoundersLandingPage user={user} />} />
      <Route path="/mentor/:token" element={<MentorInvitePage user={user} onUserRefresh={refreshEffectiveUser} />} />
      <Route
        path="/oneday"
        element={
          isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : user && isOneDayMember ? (
            renderAppShell(
              { initialTab: "OneDay Community" },
              { skipProfileCompletion: true }
            )
          ) : (
            <OneDayEntryPage user={user} onUserRefresh={refreshEffectiveUser} />
          )
        }
      />
      <Route 
        path="/home" 
        element={
          user ? (
            renderAppShell({ initialTab: 'Home' })
          ) : (
            <Navigate to="/" replace />
          )
        } 
      />
      <Route 
        path="/login" 
        element={
          user ? (
            renderAppShell({ initialTab: 'Home' })
          ) : (
            <AuthPage 
              onLogin={handleLogin} 
              onBack={() => navigate('/')} 
              isDarkMode={isDarkMode} 
            />
          )
        } 
      />
      <Route 
        path="/auth/callback" 
        element={<AuthCallback onLogin={applyAuthenticatedUser} />}
      />
      <Route
        path="/mcp/authorize"
        element={<McpAuthorizePage isDarkMode={isDarkMode} />}
      />
      <Route path="/pick-plan" element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : <PickPlanPage user={user} />} />
      <Route path="/verify-student" element={<Navigate to="/pricing" replace />} />
      <Route path="/privacy" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><PrivacyPolicy /></Suspense>} />
      <Route path="/terms" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><TermsOfService /></Suspense>} />
      <Route path="/sms" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><SmsOptInPage /></Suspense>} />
      <Route path="/book" element={<Suspense fallback={null}><BookDownloadPage /></Suspense>} />
      <Route path="/research" element={<Navigate replace to="/science" />} />
      <Route path="/faq" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><FAQPage /></Suspense>} />
      <Route path="/why-ultradia" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><WhyUltradiaPage /></Suspense>} />
      <Route path="/features" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><FeaturesPage /></Suspense>} />
      <Route path="/integrations" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><IntegrationsPage /></Suspense>} />
      {/* Deprecated routes, server also issues 301/410 for these so crawlers
          that do not run JS land on the correct destination or Gone signal. */}
      <Route path="/preview" element={<Navigate to="/" replace />} />
      <Route path="/testimonials" element={<Navigate to="/about" replace />} />
      <Route path="/philosophy" element={<Navigate to="/about" replace />} />
      <Route path="/media" element={<Navigate to="/blog" replace />} />
      <Route path="/media/:slug" element={<Navigate to="/blog" replace />} />
      <Route path="/about" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><AboutPage user={user} /></Suspense>} />
      <Route path="/community" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><CommunityPage /></Suspense>} />
      <Route path="/circles" element={user ? renderAppShell({ initialTab: 'Circle' }) : <Navigate to="/auth?mode=login&redirect=%2Fcircles" replace />} />
      <Route path="/collaborative-accountability" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><CollaborativeAccountabilityPage /></Suspense>} />
      <Route path="/ultradian-rhythm-productivity" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><UltradianRhythmPage /></Suspense>} />
      <Route path="/team-accountability-software" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><TeamAccountabilitySoftwarePage /></Suspense>} />
      <Route path="/ultradia-vs-focusmate" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><ComparisonPage slug="ultradia-vs-focusmate" /></Suspense>} />
      <Route path="/ultradian-vs-pomodoro" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><ComparisonPage slug="ultradian-vs-pomodoro" /></Suspense>} />
      <Route path="/ultradian-vs-time-blocking" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><ComparisonPage slug="ultradian-vs-time-blocking" /></Suspense>} />
      <Route path="/focusmate-alternative" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><SeoLandingPage slug="focusmate-alternative" /></Suspense>} />
      <Route path="/flow-club-alternative" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><ComparisonPage slug="flow-club-alternative" /></Suspense>} />
      <Route path="/focus-sprint-app-for-real-estate-agents" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><SeoLandingPage slug="focus-sprint-app-for-real-estate-agents" /></Suspense>} />
      <Route path="/what-is-the-ultradian-method" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><SeoLandingPage slug="what-is-the-ultradian-method" /></Suspense>} />
      <Route path="/upsprint-vs-sisu-follow-up-boss" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><ComparisonPage slug="upsprint-vs-sisu-follow-up-boss" /></Suspense>} />
      <Route path="/for-real-estate-agents" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><SeoLandingPage slug="for-real-estate-agents" /></Suspense>} />
      <Route path="/for-sales" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><SeoLandingPage slug="for-sales" /></Suspense>} />
      <Route path="/for-founders" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="for-founders" /></Suspense>} />
      <Route path="/for-students" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="for-students" /></Suspense>} />
      <Route path="/for-small-business" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="for-small-business" /></Suspense>} />
      <Route path="/for-coaches-consultants" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="for-coaches-consultants" /></Suspense>} />
      <Route path="/caveday-alternative" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="caveday-alternative" /></Suspense>} />
      <Route path="/virtual-coworking-on-zoom" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="virtual-coworking-on-zoom" /></Suspense>} />
      <Route path="/ultradia-vs-zoom" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="ultradia-vs-zoom" /></Suspense>} />
      <Route path="/ultradia-vs-google-meet" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="ultradia-vs-google-meet" /></Suspense>} />
      <Route path="/body-doubling-for-adhd" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><BodyDoublingAdhdPage /></Suspense>} />
      <Route path="/what-is-body-doubling" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="what-is-body-doubling" /></Suspense>} />
      <Route path="/best-body-doubling-apps" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><BestBodyDoublingAppsPage /></Suspense>} />
      <Route path="/what-is-virtual-coworking" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><WhatIsVirtualCoworkingPage /></Suspense>} />
      <Route path="/the-90-minute-cycle" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="the-90-minute-cycle" /></Suspense>} />
      <Route path="/pomodoro-vs-90-minute-cycle" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><SeoLandingPage slug="pomodoro-vs-90-minute-cycle" /></Suspense>} />
      <Route path="/blog" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><BlogIndex /></Suspense>} />
      <Route path="/blog/:slug" element={<Suspense fallback={<div className="min-h-screen bg-[#f8f9fa]" />}><ArticleLayout /></Suspense>} />
      <Route path="/pricing" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><PricingPage user={user} /></Suspense>} />
      <Route path="/how-it-works" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><HowItWorksPage user={user} /></Suspense>} />
      <Route path="/science" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><SciencePage user={user} /></Suspense>} />
      <Route path="/method" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><MethodPage user={user} /></Suspense>} />
      <Route path="/auth/magic/:token" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><MagicLinkLandingPage /></Suspense>} />
      <Route path="/teams/accept/:token" element={<Suspense fallback={<div className="min-h-screen bg-[#ffffff]" />}><AcceptInvitePage user={user} onSignIn={() => navigate('/auth?mode=login')} /></Suspense>} />
      <Route path="/business/setup" element={user ? <BusinessSetupPage /> : <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent('/business/setup')}`} replace />} />
      <Route path="/business" element={<BusinessGate user={user} />} />
      <Route path="/team" element={<Suspense fallback={<PageSkeleton variant="team" />}><TeamDashboardPage user={user} onSignIn={() => navigate('/auth?mode=login')} /></Suspense>} />
      <Route path="/admin" element={<AdminPage user={user} />} />
      <Route path="/admin/partner-programs" element={<PlatformPartnerProgramsPage user={user} />} />
      <Route path="/programs" element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : user ? <PartnerProgramsPage user={user} /> : <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent('/programs')}`} replace />} />
      {/* One-screen Today: Leadership opens in place on Today (?panel=team). */}
      <Route path="/program/fulton-grace" element={oneScreenToday && user ? <Navigate to="/home?panel=team" replace /> : isFultonGraceDedicatedHost && !isFultonGraceProgramPath(location.pathname) ? <Navigate to="/" replace /> : <PartnerProgramPage user={user} onUserRefresh={refreshEffectiveUser} onLogout={handleLogout} />} />
      <Route path="/program/:slug" element={isFultonGraceDedicatedHost && !isFultonGraceProgramPath(location.pathname) ? <Navigate to="/" replace /> : <PartnerProgramPage user={user} onUserRefresh={refreshEffectiveUser} onLogout={handleLogout} />} />
      <Route path="/fulton-grace" element={oneScreenToday && user ? <Navigate to="/home?panel=team" replace /> : <PartnerProgramPage user={user} onUserRefresh={refreshEffectiveUser} onLogout={handleLogout} slug="fulton-grace" />} />
      <Route path="/coworking-demo" element={<Navigate to="/?cowork=1" replace />} />
      {/* Live coworking deep-link (e.g. /coworking?room=<key> room invites and the
          landing-page "Live room status" peek). Mounts the app straight onto the
          Sprint Rooms tab; LiveRoomsSection reads ?room=/?sprint= and drops the
          user into the chosen room. Anonymous visitors are bounced through signup,
          carrying the destination so they land in the room after auth. */}
      <Route
        path="/coworking"
        element={
          user ? (
            renderAppShell({ initialTab: "Sprint Rooms" })
          ) : (
            <Navigate
              to={`/auth?mode=signup&redirect=${encodeURIComponent('/coworking' + location.search)}`}
              replace
            />
          )
        }
      />
      {/* Coworking day-schedule deep-link: mounts the app on the Schedule tab. */}
      <Route
        path="/schedule"
        element={
          user ? (
            renderAppShell({ initialTab: "Schedule" })
          ) : (
            <Navigate
              to={`/auth?mode=signup&redirect=${encodeURIComponent('/schedule')}`}
              replace
            />
          )
        }
      />
      <Route path="/join" element={<PartnerJoinPage user={user} onUserRefresh={refreshEffectiveUser} onLogout={handleLogout} />} />
      <Route path="/join/:roomId" element={<Suspense fallback={<div className="min-h-screen bg-[var(--canvas)]" />}><RoomJoinPage user={user} /></Suspense>} />
      <Route path="/rooms" element={<Suspense fallback={<PageSkeleton variant="rooms" />}><RoomsMarketplacePage user={user} /></Suspense>} />
      <Route path="/log/:handle" element={<Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}><PublicWorkLogPage /></Suspense>} />
      {/* Personal invite codes. Older /join/<code> links still reach Room
          lookup first, which forwards a confirmed invite code here. */}
      <Route path="/join/referral/:referralCode" element={<ReferralJoinRedirect />} />
      <Route path="/calendar" element={<Navigate to="/home" replace />} />
      <Route 
        path="/focus" 
        element={
          user ? (
            renderAppShell({ initialTab: "Focus" })
          ) : (
            <AuthPage 
              onLogin={handleLogin} 
              onBack={() => navigate('/')} 
              isDarkMode={isDarkMode} 
            />
          )
        } 
      />
      <Route 
        path="/profile" 
        element={
          user ? (
            renderAppShell({ initialTab: "Profile" })
          ) : (
            <AuthPage 
              onLogin={handleLogin} 
              onBack={() => navigate('/')} 
              isDarkMode={isDarkMode} 
            />
          )
        } 
      />
      <Route
        path="/people"
        element={
          user ? (
            renderAppShell({ initialTab: "People" })
          ) : (
            <AuthPage
              onLogin={handleLogin}
              onBack={() => navigate('/')}
              isDarkMode={isDarkMode}
            />
          )
        }
      />
      <Route
        path="/experiences"
        element={
          user ? (
            renderAppShell({ initialTab: "Experiences" })
          ) : (
            <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent('/experiences')}`} replace />
          )
        }
      />
      <Route
        path="/reports"
        element={
          user ? (
            renderAppShell({ initialTab: "Reports" })
          ) : (
            <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent('/reports')}`} replace />
          )
        }
      />
      <Route
        path="/messages"
        element={
          user ? (
            renderAppShell({ initialTab: "Messages" })
          ) : (
            <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent('/messages')}`} replace />
          )
        }
      />
      {/* Hibernated advanced features stay available to members who follow an
          intentional saved/shared link, without competing in primary or More navigation. */}
      {ADVANCED_DESTINATIONS.map((destination) => (
        <Route
          key={destination.key}
          path={destination.path}
          element={
            user ? (
              renderAppShell({ initialTab: destination.tab })
            ) : (
              <Navigate to={advancedDestinationLoginPath(destination)} replace />
            )
          }
        />
      ))}
      <Route path="/my-coach" element={<Navigate to="/home" replace />} />
      <Route path="/rg-group" element={<Navigate to="/group-spaces/group_space_rg-group" replace />} />
      {["/group-spaces", "/group-spaces/:spaceId"].map(path => (
        <Route key={path} path={path} element={user
          ? <GroupSpacesPage
            user={user}
            onUserRefresh={refreshEffectiveUser}
            renderWorkspace={({ workspace, workspaceContent }) => renderAppShell({
              initialTab: 'Focus',
              workspace,
              workspaceContent,
            })}
          />
          : <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname)}`} replace />} />
      ))}
      <Route
        path="/coaching-week"
        element={
          user ? (
            <WeeklyCoachingPage user={user} />
          ) : (
            <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent(`/coaching-week${location.search}${location.hash}`)}`} replace />
          )
        }
      />
      <Route 
        path="/app" 
        element={
          user ? (
            renderAppShell({ initialTab: 'Home' })
          ) : (
            <AuthPage 
              onLogin={handleLogin} 
              onBack={() => navigate('/')} 
              isDarkMode={isDarkMode} 
            />
          )
        } 
      />
      <Route 
        path="/subscription/success" 
        element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : (
          <SubscriptionSuccess 
            user={user} 
            onLogin={handleLogin}
            isDarkMode={isDarkMode} 
          />
        )}
      />
      <Route 
        path="/subscription/cancel" 
        element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : (
          <SubscriptionCancel 
            isDarkMode={isDarkMode} 
          />
        )}
      />
      <Route 
        path="/demo" 
        element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : (
          <DemoPreview 
            onGetStarted={() => navigate('/login')} 
            isDarkMode={isDarkMode}
          />
        )}
      />
      {/* Coach Portal Routes */}
      <Route 
        path="/coach/login" 
        element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : (
          <CoachLoginWrapper onCoachLogin={(coach) => {
            // Store coach session and redirect
            window.location.href = '/coach/dashboard';
          }} />
        )}
      />
      <Route 
        path="/coach/dashboard" 
        element={isFultonGraceDedicatedHost ? <Navigate to="/" replace /> : <CoachDashboardWrapper />}
      />
      <Route 
        path="/auth" 
        element={
          user ? (
            renderAppShell({ initialTab: 'Home' })
          ) : (
            <AuthPage 
              onLogin={handleLogin} 
              onBack={() => navigate('/')} 
              isDarkMode={isDarkMode} 
            />
          )
        } 
      />
      <Route path="*" element={isFultonGraceDedicatedHost ? <FultonGraceNotFound /> : window.location.hostname === "oneday.upsprint.io" ? <PartnerHostStatus partner="oneday" notFound /> : isSoberFoundersHost() ? <PartnerHostStatus partner="sober-founders" notFound /> : <NotFoundPage />} />
    </Routes>
    </Suspense>
    </ActiveTabContext.Provider>
    </AppWarmContext.Provider>
    {/* Floating "Start a Sprint" CTA, authed app surfaces only.
        Skipped inside AppShell (its nav carries the same "Start a Sprint"
         pill and launch handler), on marketing/auth/share routes which carry
         their own surfaces, Partner Experiences (which carries its own
         destination actions), and hidden entirely for paywalled users. */}
    {user && showMemberTools && !user.requires_checkout && (() => {
      if (appShellTab !== null) return null;
      const blocked = new Set(["/", "/method", "/auth", "/pricing", "/about", "/privacy", "/terms", "/rooms", "/pick-plan", "/book", "/coaching-week"]);
      const p = location.pathname;
      if (isFultonGraceEntryRoute) return null;
      if (["Focus", "Home", "OneDay Community", "Circle", "Experiences", "Reports"].includes(appShellTab) || blocked.has(p) || p === "/group-spaces" || p.startsWith("/group-spaces/") || p.startsWith("/auth/") || p.startsWith("/join/") || p.startsWith("/log/") || p.startsWith("/coworking") || p.startsWith("/subscription")) {
        return null;
      }
      return (
        <div className={appShellWarm ? "theme-app-warm" : "theme-app-dark"}>
          <CreateRoomNowButton variant="fab" authed themeWarm={appShellWarm} />
        </div>
      );
    })()}
    {/* Floating Timer - shows when a sprint is active, EXCEPT on the Focus tab
        where the full timer card is already on screen (it was redundant there
        and, on mobile, covered the bottom nav). On AppShell tabs it lifts above
        the mobile bottom nav. */}
    {user && showMemberTools && location.pathname !== "/book" && appShellTab !== "Focus" && (
      <div className={appShellWarm ? "theme-app-warm" : "theme-app-dark"}>
        <Suspense fallback={null}><FloatingTimer isDarkMode={isDarkMode} aboveMobileNav={appShellTab !== null} /></Suspense>
      </div>
    )}
    {/* Sprint Suggestion Toast */}
    {user && showMemberTools && location.pathname !== "/book" && <SprintProgramSuggestionWrapper isDarkMode={isDarkMode} />}
    {/* Sprint Recap modal, auto-shown after a sprint window ends if a teammate closed work */}
    {user && showMemberTools && (
      <Suspense fallback={null}>
        <SprintRecapWatcher />
      </Suspense>
    )}
    {/* Onboarding Tooltips - REMOVED: clunky popup cards */}
    {/* Exit-intent popup removed: an attention-grab on the way out is off-brand */}
    {/* for a focus tool, and it stacked on the landing page's honest-question ask. */}
    </PromptQueueProvider>
    </SprintRoomProvider>
    </SprintProgramProvider>
    </RoomTaskSelectionProvider>
    </TimerProvider>
  );
}

// Wrapper component to use sprint program context for toast
function SprintProgramSuggestionWrapper({ isDarkMode }) {
  const { suggestion, showSuggestionToast, dismissSuggestion } = useSprintProgram();
  const navigate = useNavigate();
  // One-screen Today: the suggestion waits its turn in the prompt queue.
  const slot = usePromptSlot('sprint-suggestion', Boolean(showSuggestionToast));
  const dismiss = () => { slot.dismiss(); dismissSuggestion(); };
  
  const handleStartNextSprint = () => {
    slot.dismiss();
    navigate('/focus');
  };
  
  return (
    <Suspense fallback={null}>
      <SprintSuggestionToast
        suggestion={suggestion}
        isVisible={slot.active}
        onDismiss={dismiss}
        onStartNextSprint={handleStartNextSprint}
        isDarkMode={isDarkMode}
      />
    </Suspense>
  );
}

function BusinessGate({ user }) {
  const location = useLocation();
  if (!user) {
    return <Navigate to={`/auth?mode=login&redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (shouldRequireBusinessSetup(user)) {
    return <Navigate to="/business/setup" replace state={{ from: location.pathname + location.search }} />;
  }
  return <BusinessDashboardPage user={user} />;
}

// Coach Login Wrapper Component
function CoachLoginWrapper({ onCoachLogin }) {
  const navigate = useNavigate();
  
  const handleCoachLogin = (coach) => {
    // Coach logged in successfully
    navigate('/coach/dashboard');
  };
  
  return <CoachLogin onCoachLogin={handleCoachLogin} />;
}

// Coach Dashboard Wrapper Component
function CoachDashboardWrapper() {
  const navigate = useNavigate();
  const [coach, setCoach] = useState(null);
  const [loading, setLoading] = useState(true);
  
  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('ultradia-coach-token');
      if (!token) {
        navigate('/coach/login');
        return;
      }
      
      try {
        const API_URL = process.env.REACT_APP_BACKEND_URL;
        const res = await fetch(`${API_URL}/api/coach/auth/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (res.ok) {
          const data = await res.json();
          setCoach(data);
        } else {
          localStorage.removeItem('ultradia-coach-token');
          navigate('/coach/login');
        }
      } catch (err) {
        navigate('/coach/login');
      } finally {
        setLoading(false);
      }
    };
    
    checkAuth();
  }, [navigate]);
  
  const handleLogout = () => {
    localStorage.removeItem('ultradia-coach-token');
    navigate('/coach/login');
  };
  
  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-app-action"></div>
      </div>
    );
  }
  
  return <CoachDashboard coach={coach} onLogout={handleLogout} />;
}

// The sample-only demo must not mount real account timers, prompts or API effects.
function App() {
  const { pathname, search } = useLocation();
  const isFultonGraceDedicatedHost = isFultonGraceHost();
  const isFultonGraceEntry = isFultonGraceEntryPath(pathname, search)
    || (pathname === "/auth" && (() => {
      try {
        const target = new URL(new URLSearchParams(search).get("redirect") || "/", window.location.origin);
        return target.origin === window.location.origin && isFultonGraceEntryPath(target.pathname, target.search);
      } catch { return false; }
    })());
  useLayoutEffect(() => {
    if (isFultonGraceDedicatedHost) {
      applyFultonGraceDocumentMetadata(document, window.location.origin);
    }
    else if (isFultonGraceEntry) return applyFultonGraceEntryName(document);
  }, [isFultonGraceDedicatedHost, isFultonGraceEntry, pathname]);
  if (!isFultonGraceDedicatedHost && /^\/demo\/fulton-grace\/?$/.test(pathname)) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}>
        <FultonGraceDemo />
      </Suspense>
    );
  }
  return <SiteBrandProvider><UpSprintApp /></SiteBrandProvider>;
}

export default App;
