import React, { useEffect, useState } from "react";
import analytics from "../utils/analytics";
import { BrandText } from "./Logo";
import PopupCloseButton from './PopupCloseButton';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const ACTIONS = [
  {
    key: "sprint",
    tab: "Focus",
    eyebrow: "Start here",
    title: "Start a Sprint",
    description: "Choose a Commitment and begin a Sprint",
    icon: "play",
  },
  {
    key: "room",
    tab: "Sprint Rooms",
    eyebrow: "With others",
    title: "Join a Sprint Room",
    description: "Focus live with other members in a shared Room",
    icon: "people",
  },
  {
    key: "project",
    tab: "Projects",
    eyebrow: "Reach an outcome",
    title: "Start a Project",
    description: "Turn a finite outcome into reviewable Commitments",
    icon: "project",
  },
  {
    key: "plan",
    tab: "Plans",
    eyebrow: "Make a plan",
    title: "Build a Plan",
    description: "Set dated goals or recurring operating rhythms",
    icon: "plan",
    gated: true,
  },
  {
    key: "coach",
    tab: "Coach",
    eyebrow: "Find a next move",
    title: "Ask the coach",
    description: "Get a recommendation for your next move",
    icon: "chat",
  },
  {
    key: "commitments",
    tab: "Commitments",
    eyebrow: "Keep the thread",
    title: "Review today's commitments",
    description: "See what's open and check things off",
    icon: "check",
  },
];

const number = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const firstName = (user) => {
  const name = user?.name || user?.full_name || user?.firstName || "";
  return String(name).trim().split(/\s+/)[0] || "there";
};

const Icon = ({ name, size = 20 }) => {
  const paths = {
    play: <><path d="m9.5 7.4 6.2 4.1a.6.6 0 0 1 0 1l-6.2 4.1a.6.6 0 0 1-.9-.5V7.9a.6.6 0 0 1 .9-.5Z" /><circle cx="12" cy="12" r="9" /></>,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.3-3 2.1-4.5 5.5-4.5s5.2 1.5 5.5 4.5M15 5.5a3 3 0 0 1 0 5.8M16 14.7c2.7.3 4.2 1.7 4.5 4.3" /></>,
    project: <><path d="M4 6.5h16v13H4z" /><path d="M8 3.5h8M8 10h8M8 14h5" /></>,
    plan: <><path d="M7 3.5h7l3 3V20.5H7z" /><path d="M14 3.5v3h3M9.5 12h5M9.5 15.5h5" /></>,
    chat: <><path d="M5 5.5h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4.5 3v-3H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" /><path d="M7.5 10.8h.01M11.5 10.8h.01M15.5 10.8h.01" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
    arrow: <><path d="M5 12h13M13 6l6 6-6 6" /></>,
    refresh: <><path d="M20 11a8 8 0 0 0-14.8-3L3 11M4 5v6h6M4 13a8 8 0 0 0 14.8 3L21 13m-1 6v-6h-6" /></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
};

const Stat = ({ label, value, note, accent, isDarkMode }) => (
  <div className={`home-stat ${accent ? "home-stat-accent" : ""} ${isDarkMode ? "home-dark-card" : ""}`}>
    <p className="home-stat-label">{label}</p>
    <p className="home-stat-value">{value}</p>
    {note && <p className="home-stat-note">{note}</p>}
  </div>
);

const LoadingStats = ({ isDarkMode }) => (
  <div className={`home-stats-panel ${isDarkMode ? "home-dark-card" : ""}`} aria-label="Loading progress" aria-busy="true">
    <div className="home-panel-heading"><span className="home-skeleton home-skeleton-title" /><span className="home-skeleton home-skeleton-action" /></div>
    <div className="home-stat-grid">{[1, 2, 3].map((item) => <div className="home-stat" key={item}><span className="home-skeleton home-skeleton-line" /><span className="home-skeleton home-skeleton-number" /></div>)}</div>
  </div>
);

const HOME_STYLES = `
  .authenticated-home{min-height:100dvh;background:var(--bg-primary);color:var(--ink);font-family:var(--font-body,system-ui,sans-serif);padding:clamp(1.25rem,3vw,2.75rem) 1rem 3rem}.home-shell{max-width:1120px;margin:0 auto}.home-welcome{display:flex;justify-content:space-between;align-items:flex-start;padding:.5rem 0 clamp(1.75rem,4vw,3rem);border-bottom:1px solid var(--border-light)}.home-welcome-copy{max-width:700px}.home-date,.home-kicker,.home-action-eyebrow,.home-stat-label{font-size:.68rem;text-transform:uppercase;letter-spacing:.16em;font-weight:700;color:var(--app-action);margin:0}.home-welcome h1,.home-section-intro h2,.home-section-heading h2,.home-next h2{font-family:var(--font-display,Georgia,serif);font-weight:400}.home-welcome h1{font-size:clamp(2.35rem,5vw,4.4rem);letter-spacing:-.05em;line-height:1.02;margin:.7rem 0 .9rem}.home-welcome h1 span,.home-mark,.home-stat-accent .home-stat-value{color:var(--app-action)}.home-lede{color:var(--text-secondary);font-size:1rem;margin:0}.home-mark{width:48px;height:48px;border:1px solid var(--border-light);border-radius:50%;display:grid;place-items:center;font-family:var(--font-display,Georgia,serif);font-size:1.35rem}.home-next{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(220px,.55fr);gap:2rem;align-items:stretch;margin:clamp(1.75rem,4vw,3.25rem) 0 0;padding:clamp(1.35rem,3vw,2.25rem);border-radius:1.35rem;background:var(--ink);color:var(--surface);box-shadow:var(--shadow-lg)}.home-next .home-kicker{color:var(--app-action)}.home-next h2{font-size:clamp(1.8rem,3.7vw,3rem);line-height:1.05;letter-spacing:-.04em;margin:.5rem 0 .75rem;max-width:650px}.home-next-copy>p:not(.home-kicker){color:var(--section-tint);font-size:.92rem;line-height:1.5;margin:0;max-width:560px}.home-next-actions{display:flex;align-items:center;gap:.75rem;flex-wrap:wrap;margin-top:1.4rem}.home-next-primary,.home-next-secondary{border-radius:999px;padding:.72rem 1.05rem;font:inherit;font-size:.82rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:.45rem;transition:transform .2s ease,background .2s ease}.home-next-primary{border:1px solid var(--app-action);background:var(--app-action);color:var(--app-on-action)}.home-next-primary:hover{background:var(--app-action-hover);transform:translateY(-2px)}.home-next-secondary{border:1px solid var(--border-light);background:transparent;color:var(--surface)}.home-next-secondary:hover{background:var(--section-tint);transform:translateY(-2px)}.home-next-primary:focus-visible,.home-next-secondary:focus-visible,.home-action:focus-visible,.home-secondary-link:focus-visible,.home-text-button:focus-visible,.home-icon-button:focus-visible,.home-retry:focus-visible{outline:3px solid var(--app-action);outline-offset:3px}.home-next-side{border-left:1px solid var(--border-light);padding-left:2rem;display:flex;flex-direction:column;justify-content:center;gap:.65rem}.home-next-side-label{font-size:.67rem;text-transform:uppercase;letter-spacing:.16em;color:var(--section-tint)}.home-next-side strong{font-family:var(--font-display,Georgia,serif);font-size:2.25rem;font-weight:400;letter-spacing:-.04em}.home-next-side p{color:var(--section-tint);font-size:.78rem;line-height:1.45;margin:0;max-width:170px}.home-first-run-next{box-shadow:0 24px 55px rgba(138,34,31,.2)}.home-first-run-next .home-next-primary{padding-left:1.25rem;padding-right:1.25rem}.home-launch-section{padding:clamp(2.25rem,5vw,4rem) 0 2.5rem}.home-section-intro,.home-section-heading{display:flex;justify-content:space-between;align-items:end;gap:1rem;margin-bottom:1.1rem}.home-section-intro h2,.home-section-heading h2{font-size:clamp(1.65rem,3vw,2.25rem);letter-spacing:-.03em;margin:.35rem 0 0}.home-section-intro>p,.home-section-heading>p{font-size:.82rem;color:var(--text-secondary);margin:0 0 .25rem}.home-action-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:.75rem}.home-action,.home-stats-panel,.home-community-card{border:1px solid var(--border-light);border-radius:1rem;background:var(--surface);color:var(--ink)}.home-action{min-height:145px;text-align:left;padding:1.1rem;cursor:pointer;display:flex;flex-direction:column;position:relative;transition:transform .2s ease,box-shadow .2s ease,border-color .2s ease}.home-action:hover{transform:translateY(-3px);border-color:var(--app-action);box-shadow:var(--shadow-md)}.home-action-icon{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--app-action-dim);color:var(--app-action);margin-bottom:auto}.home-action-copy{display:flex;flex-direction:column;gap:.3rem;margin-top:1rem}.home-action-copy strong{font-size:.98rem;font-weight:650}.home-action-copy>span:last-child{font-size:.75rem;color:var(--text-secondary);line-height:1.4}.home-action-arrow{position:absolute;right:1rem;bottom:1rem;opacity:.45;transition:transform .2s ease}.home-action:hover .home-action-arrow{transform:translateX(3px);opacity:1}.home-secondary-links{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:.35rem;border-top:1px solid var(--border-light);border-bottom:1px solid var(--border-light);padding:.35rem 0}.home-secondary-link{min-height:3.4rem;border:0;border-radius:.55rem;background:transparent;color:var(--text-secondary);padding:.55rem .65rem;cursor:pointer;display:flex;align-items:center;gap:.65rem;text-align:left;font:inherit;transition:background .2s ease,color .2s ease}.home-secondary-link:hover{background:var(--surface);color:var(--ink)}.home-secondary-link .home-action-icon{flex:0 0 30px;width:30px;height:30px;margin:0}.home-secondary-link .home-action-copy{gap:0;margin:0}.home-secondary-link .home-action-copy strong{font-size:.84rem}.home-secondary-link .home-action-copy>span:last-child{display:none}.home-secondary-link .home-action-eyebrow{font-size:.56rem}.home-secondary-link .home-action-arrow{position:static;margin-left:auto;opacity:.45}.home-progress-layout{display:flex;flex-direction:column;gap:2.25rem;padding-bottom:2.5rem}.home-section-heading{align-items:center}.home-text-button,.home-icon-button,.home-retry{border:0;background:none;color:var(--app-action);cursor:pointer;font:inherit;font-size:.8rem;display:inline-flex;align-items:center;gap:.35rem;padding:.35rem}.home-icon-button{border:1px solid var(--border-light);border-radius:8px;color:var(--text-secondary);padding:.6rem}.home-stats-panel,.home-community-card{box-shadow:var(--shadow-md)}.home-progress-ribbon{padding:.7rem 1rem;border-bottom:1px solid var(--border-light);font-size:.72rem;color:var(--text-secondary);display:flex;align-items:center;gap:.5rem}.home-ribbon-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--status-success)}.home-stat-grid{display:grid;grid-template-columns:repeat(3,1fr)}.home-personal-stat-grid{grid-template-columns:repeat(5,1fr)}.home-stat{padding:1rem .9rem;min-height:108px;border-right:1px solid var(--border-light)}.home-stat:last-child{border-right:0}.home-stat-label{color:var(--text-secondary);font-size:.6rem;letter-spacing:.1em;line-height:1.35}.home-stat-value{font-family:var(--font-display,Georgia,serif);font-size:clamp(1.55rem,3vw,2.35rem);line-height:1;margin:.65rem 0 .45rem;letter-spacing:-.04em}.home-stat-note{font-size:.68rem;line-height:1.35;color:var(--text-secondary);margin:0}.home-community-card{min-height:0}.home-community-state{min-height:150px;padding:1.35rem;display:flex;flex-direction:column;justify-content:center;color:var(--text-secondary);font-size:.8rem}.home-state-title{color:var(--ink);font-weight:650;margin:0 0 .35rem;font-size:.92rem}.home-site-stat-grid{grid-template-columns:repeat(3,1fr)}.home-empty-note{padding:.9rem 1rem 0;color:var(--text-secondary);font-size:.72rem}.home-retry{margin:.7rem 0 0;padding:0;font-size:.76rem}.home-skeleton{display:block;background:var(--app-action-dim);border-radius:5px;animation:home-pulse 1.5s ease-in-out infinite}.home-skeleton-line{width:70px;height:8px}.home-skeleton-line.wide{width:150px}.home-skeleton-number{width:80px;height:30px;margin-top:1rem}.home-skeleton-title{width:130px;height:14px}.home-skeleton-action{width:55px;height:14px}.home-skeleton-circle{width:58px;height:58px;margin-bottom:1rem}.home-panel-heading{display:flex;justify-content:space-between;padding:1.1rem 1rem 0}@keyframes home-pulse{50%{opacity:.45}}.home-footer{display:flex;align-items:center;gap:1rem;justify-content:center;color:var(--text-secondary);font-family:var(--font-display,Georgia,serif);font-style:italic;font-size:.86rem}.home-footer-line{height:1px;background:var(--border-light);flex:1;max-width:120px}.home-dark .home-next{background:var(--ink);color:var(--surface)}.home-dark .home-next-primary{background:var(--app-action);border-color:var(--app-action);color:var(--app-on-action)}
  .home-next,.home-dark .home-next{background:var(--status-error);color:var(--surface);cursor:pointer;transition:transform .2s ease,box-shadow .2s ease}.home-next:hover{transform:translateY(-2px);box-shadow:0 20px 42px rgba(138,34,31,.22)}.home-next .home-kicker,.home-next-side-label{color:var(--surface)}.home-next-copy>p:not(.home-kicker),.home-next-side p{color:var(--surface)}.home-next-side{border-color:rgba(255,255,255,.58)}.home-next-primary,.home-dark .home-next-primary{background:var(--surface);border-color:var(--surface);color:var(--status-error)}.home-next-primary:hover{background:var(--section-tint)}.home-next-secondary{border-color:rgba(255,255,255,.68);color:var(--surface)}.home-next-secondary:hover{background:rgba(255,255,255,.14)}.home-next:focus-visible{outline:3px solid var(--surface);outline-offset:4px}
  .home-welcome-actions{display:flex;align-items:center;gap:.8rem}.home-community-link{border:0;background:transparent;color:var(--app-action);font:inherit;font-size:.84rem;font-weight:700;padding:.55rem .2rem;cursor:pointer;text-underline-offset:4px}.home-community-link:hover{text-decoration:underline}.home-guide-backdrop{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:1rem;background:rgba(22,30,34,.58);backdrop-filter:blur(4px)}.home-guide{width:min(100%,540px);max-height:calc(100dvh - 2rem);overflow:auto;border:1px solid var(--border-light);border-radius:1.25rem;background:var(--surface);color:var(--ink);box-shadow:var(--shadow-lg);padding:clamp(1.35rem,4vw,2rem)}.home-guide-top{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}.home-guide h2{font-family:var(--font-display,Georgia,serif);font-size:clamp(1.75rem,4vw,2.35rem);font-weight:400;letter-spacing:-.035em;line-height:1.08;margin:.35rem 0 .65rem}.home-guide-intro{color:var(--text-secondary);line-height:1.55;margin:0}.home-guide-close{border:1px solid var(--border-light);border-radius:999px;background:transparent;color:var(--text-secondary);width:2rem;height:2rem;cursor:pointer;font-size:1.2rem;line-height:1}.home-guide-steps{display:grid;gap:.75rem;margin:1.5rem 0}.home-guide-step{display:grid;grid-template-columns:2rem 1fr;gap:.8rem}.home-guide-number{display:grid;place-items:center;width:2rem;height:2rem;border-radius:50%;background:var(--app-action-dim);color:var(--app-action);font-size:.78rem;font-weight:800}.home-guide-step strong{display:block;font-size:.95rem;margin:.08rem 0 .2rem}.home-guide-step p{color:var(--text-secondary);font-size:.84rem;line-height:1.45;margin:0}.home-guide-action{width:100%;border:1px solid var(--app-action);border-radius:999px;background:var(--app-action);color:var(--app-on-action);padding:.8rem 1rem;font:inherit;font-size:.88rem;font-weight:750;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:.45rem}.home-guide-action:hover{background:var(--app-action-hover)}.home-community-link:focus-visible,.home-guide-close:focus-visible,.home-guide-action:focus-visible{outline:3px solid var(--app-action);outline-offset:3px}
  .home-feature-guide{width:min(100%,590px)}.home-guide-actions{display:flex;align-items:center;gap:.7rem}.home-guide-actions .home-guide-action{flex:1}.home-guide-secondary{flex:1;border:1px solid var(--border-light);border-radius:999px;background:transparent;color:var(--ink);padding:.8rem 1rem;font:inherit;font-size:.88rem;font-weight:700;cursor:pointer}.home-guide-action:disabled,.home-guide-secondary:disabled{cursor:wait;opacity:.6}.home-guide-error{margin:0 0 1rem;color:var(--status-error);font-size:.82rem}.home-guide-secondary:focus-visible{outline:3px solid var(--app-action);outline-offset:3px}
  @media(max-width:900px){.home-action-grid{grid-template-columns:repeat(2,1fr)}}
   @media(max-width:767px){.authenticated-home{padding-top:1rem}.home-welcome{padding-bottom:1.75rem}.home-mark{width:40px;height:40px}.home-next{grid-template-columns:1fr;gap:1.5rem;border-radius:1.1rem}.home-next-side{border-left:0;border-top:1px solid var(--border-light);padding:1.25rem 0 0;display:grid;grid-template-columns:auto 1fr;align-items:center;column-gap:1rem}.home-next-side strong{font-size:1.8rem}.home-next-side p{max-width:none}.home-launch-section{padding-top:2.25rem}.home-section-intro,.home-section-heading{align-items:flex-start;flex-direction:column;gap:.6rem}.home-section-heading{flex-direction:row;align-items:center}.home-action-grid{display:flex;flex-direction:column}.home-action{min-height:112px}.home-secondary-links{grid-template-columns:1fr 1fr}.home-secondary-link{min-height:3.1rem}.home-progress-layout{gap:2rem}.home-stat{padding:.85rem .7rem;min-height:104px}.home-stat-grid,.home-personal-stat-grid{grid-template-columns:repeat(2,1fr)}.home-personal-stat-grid .home-stat:nth-child(2n){border-right:0}.home-personal-stat-grid .home-stat:last-child{grid-column:span 2;border-top:1px solid var(--border-light)}.home-site-stat-grid{grid-template-columns:repeat(3,1fr)}.home-site-stat-grid .home-stat{padding-left:.65rem;padding-right:.65rem}.home-stat-value{font-size:1.75rem}.home-stat-note{font-size:.63rem}.home-footer-line{max-width:45px}.home-footer{font-size:.75rem}}
  @media(prefers-reduced-motion:reduce){.home-next,.home-action,.home-action-arrow,.home-skeleton{transition:none;animation:none}.home-next:hover{transform:none}}
`;

const AuthenticatedHomePage = ({
  isDarkMode = false,
  user,
  isFirstRunEligible = false,
  sprintPlansEnabled = false,
  operatingPlansEnabled = false,
  personalStats,
  personalStatsLoading = true,
  showFeatureGuide = false,
  siteStats,
  siteStatsStatus = "loading",
  nextCommitment = null,
  onNavigate,
  onStartSprint,
  onCompleteFeatureGuide,
  onRefreshSiteStats,
}) => {
  const [showCommunityGuide, setShowCommunityGuide] = useState(false);
  const [featureGuideBusy, setFeatureGuideBusy] = useState(false);
  const [featureGuideError, setFeatureGuideError] = useState("");
  const [featureGuideDismissed, setFeatureGuideDismissed] = useState(false);
  useEffect(() => setFeatureGuideDismissed(false), [user?.user_id, user?.id]);
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const personal = personalStats || {};
  const site = siteStats || {};
  const go = (tab) => { if (typeof onNavigate === "function") onNavigate(tab); };
  const siteLoading = siteStatsStatus === "loading" || siteStatsStatus === "pending";
  const siteUnavailable = siteStatsStatus === "error" || siteStatsStatus === "unavailable" || siteStatsStatus === false;
  const completedSiteCommitments = number(site.completed_commitments ?? site.commitments_completed ?? site.completedCommitments);
  const totalSprints = number(site.total_sprints ?? site.sprints_completed ?? site.total_sprints_completed);
  const openCommitments = number(personal.open_commitments ?? personal.openCommitments);
  const sprintsToday = number(personal.sprints_completed_today ?? personal.sprintsToday);
  const streak = number(personal.current_streak_days ?? personal.current_streak ?? personal.streak ?? personal.day_streak);
  const lifetimeSprints = number(personal.total_sprints_completed ?? personal.lifetime_sprints ?? personal.lifetimeSprints);
  const completionRate = number(personal.completion_rate ?? personal.commitment_completion_rate);
  const completedCommitments = number(personal.total_commitments_completed ?? personal.completed_commitments);
  const totalCommitments = number(personal.total_commitments_created ?? personal.total_commitments);
  const focusHours = number(site.focus_hours ?? site.total_focus_hours ?? site.focusHours);
  const siteIsEmpty = completedSiteCommitments === 0 && totalSprints === 0 && focusHours === 0;
  const nextCommitmentTitle = String(nextCommitment?.title || nextCommitment?.name || nextCommitment?.text || "").trim();
  const plansEnabled = sprintPlansEnabled || operatingPlansEnabled;
  const pickAction = (action) => {
    // Preserve the established, fire-and-forget launch signal. Navigation never
    // waits for analytics to finish.
    analytics.track("quicklaunch_action_picked", {
      action_key: action.key,
      action_title: action.title,
      tab: action.tab,
      entry_point: "app_home",
    });
    go(action.tab);
  };
  const startNextSprint = () => {
    if (typeof onStartSprint === "function") {
      analytics.track("quicklaunch_action_picked", {
        action_key: ACTIONS[0].key,
        action_title: ACTIONS[0].title,
        tab: ACTIONS[0].tab,
        entry_point: "app_home",
      });
      onStartSprint();
      return;
    }
    pickAction(ACTIONS[0]);
  };
  const handleNextCardKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    startNextSprint();
  };

  const completeFeatureGuide = async (destination = null) => {
    if (featureGuideBusy) return;
    setFeatureGuideBusy(true);
    setFeatureGuideError("");
    try {
      if (typeof onCompleteFeatureGuide === "function") {
        await onCompleteFeatureGuide();
      }
      if (destination) go(destination);
    } catch {
      setFeatureGuideError("We could not save this yet. Please try again.");
      setFeatureGuideBusy(false);
    }
  };
  const skipFeatureGuide = () => {
    setFeatureGuideDismissed(true);
    void Promise.resolve().then(() => onCompleteFeatureGuide?.()).catch(() => {});
  };

  return (
    <main className={`authenticated-home ${isDarkMode ? "home-dark" : ""}`} data-testid="authenticated-home">
      <style dangerouslySetInnerHTML={{ __html: HOME_STYLES }} />
      {showFeatureGuide && !featureGuideDismissed && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) skipFeatureGuide(); }}
          title="UpSprint Feature Guide"
          description="A quick introduction to Commitments, Sprints, Community, and Progress."
          overlayClassName="home-guide-backdrop"
          className="home-guide home-feature-guide relative"
          testId="upsprint-feature-guide"
          dismissOnOutside={false}
        >
            <PopupCloseButton
              label="Skip introduction"
              onClose={skipFeatureGuide}
            />
            <div className="home-guide-top">
              <div>
                <p className="home-kicker">A quick introduction</p>
                <h2 id="feature-guide-title" className="pr-12">UpSprint Feature Guide</h2>
              </div>
            </div>
            <p className="home-guide-intro">We created UpSprint to make it easier to choose meaningful work, focus on it, and see the progress you are building.</p>
            <div className="home-guide-steps">
              <div className="home-guide-step"><span className="home-guide-number">1</span><div><strong>Commitments are what UpSprint calls tasks</strong><p>A Commitment is one concrete action you choose to move an objective forward.</p></div></div>
              <div className="home-guide-step"><span className="home-guide-number">2</span><div><strong>Sprints protect your attention</strong><p>Choose a Commitment, decide how you want to Sprint, and give it a focused block of time.</p></div></div>
              <div className="home-guide-step"><span className="home-guide-number">3</span><div><strong>Community adds quiet accountability</strong><p>Join live Sprint rooms, save a preferred room, or schedule a future Sprint alongside other members.</p></div></div>
              <div className="home-guide-step"><span className="home-guide-number">4</span><div><strong>Progress makes momentum visible</strong><p>See the focused work and completed Commitments that are moving you toward your objectives.</p></div></div>
            </div>
            {featureGuideError && <p className="home-guide-error" role="alert">{featureGuideError}</p>}
            <div className="home-guide-actions">
              <button type="button" className="home-guide-secondary" disabled={featureGuideBusy} onClick={() => completeFeatureGuide("Sprint Rooms")}>Explore Community</button>
              <button type="button" className="home-guide-action" disabled={featureGuideBusy} onClick={() => completeFeatureGuide()} data-testid="upsprint-feature-guide-complete">{featureGuideBusy ? "Saving…" : "Start with Today"}</button>
            </div>
        </AccessibleDialog>
      )}
      <div className="home-shell">
        <header className="home-welcome">
          <div>
            <p className="home-date">{dateLabel}</p>
            <h1>{greeting}, <span>{firstName(user)}.</span></h1>
            <p className="home-lede">A clear next move is enough to build momentum.</p>
          </div>
          <div className="home-welcome-actions">
            <button type="button" className="home-community-link" onClick={() => setShowCommunityGuide(true)} data-testid="home-community-guide-link">Community</button>
            <div className="home-mark" aria-hidden="true"><span>U</span></div>
          </div>
        </header>

        {showCommunityGuide && (
          <AccessibleDialog
            open
            onOpenChange={(next) => { if (!next) setShowCommunityGuide(false); }}
            title="How Community Sprints work"
            description="Sprint rooms give you a shared place to focus while you work on your own Commitment."
            overlayClassName="home-guide-backdrop"
            className="home-guide"
            testId="home-community-guide"
          >
              <div className="home-guide-top">
                <div>
                  <p className="home-kicker">Focus alongside others</p>
                  <h2 id="community-guide-title">How Community Sprints work</h2>
                </div>
                <button type="button" className="home-guide-close" onClick={() => setShowCommunityGuide(false)} aria-label="Close Community guide">×</button>
              </div>
              <p className="home-guide-intro">Sprint rooms give you a shared place to focus while you work on your own Commitment.</p>
              <div className="home-guide-steps">
                <div className="home-guide-step"><span className="home-guide-number">1</span><div><strong>Access a Sprint room</strong><p>See which community Sprints are live or coming up, then join the one that fits your schedule.</p></div></div>
                <div className="home-guide-step"><span className="home-guide-number">2</span><div><strong>Save your preferred room</strong><p>Choose a preferred room so it is ready when you plan your next focused block.</p></div></div>
                <div className="home-guide-step"><span className="home-guide-number">3</span><div><strong>Schedule your Sprint</strong><p>Add yourself to an upcoming time so you know when and where you will focus.</p></div></div>
              </div>
              <button type="button" className="home-guide-action" onClick={() => { setShowCommunityGuide(false); go("Sprint Rooms"); }} data-testid="home-community-guide-action">View Community Sprints <Icon name="arrow" size={16} /></button>
          </AccessibleDialog>
        )}

        <section
          className={`home-next ${isFirstRunEligible ? "home-first-run-next" : ""}`}
          aria-labelledby="next-move-title"
          aria-label={isFirstRunEligible ? "Your first step. Start your first Sprint." : "What's next. Start a new Sprint."}
          role="button"
          tabIndex={0}
          onClick={startNextSprint}
          onKeyDown={handleNextCardKeyDown}
          data-testid="home-next-card"
        >
          <div className="home-next-copy">
            <p className="home-kicker">{isFirstRunEligible ? "Your first step" : "What’s next"}</p>
            <h2 id="next-move-title">{isFirstRunEligible ? "Start with one focused Sprint." : nextCommitmentTitle || "Choose one thing to move today."}</h2>
            <p>{isFirstRunEligible ? "A focused block is the fastest way to turn your first visit into momentum. We'll help you choose one thing and begin." : nextCommitmentTitle ? "It is waiting for a focused block. Start small, stay with it, and let the rhythm do the rest." : "Start with one commitment, then give it your full attention. You can decide the rest after the first block."}</p>
            <div className="home-next-actions">
              <button type="button" className="home-next-primary" onClick={(event) => { event.stopPropagation(); startNextSprint(); }} data-testid="home-action-focus"><Icon name="play" size={17} />{isFirstRunEligible ? "Start your first Sprint" : "Start a Sprint"}</button>
              {!isFirstRunEligible && <button type="button" className="home-next-secondary" onClick={(event) => { event.stopPropagation(); go("Commitments"); }} data-testid="home-next-review">{nextCommitmentTitle ? "Review commitments" : "Add a commitment"} <Icon name="arrow" size={16} /></button>}
            </div>
          </div>
          <div className="home-next-side" aria-label="Sprint rhythm">
            <span className="home-next-side-label">{isFirstRunEligible ? "Your first block" : "Your rhythm"}</span>
            <strong>{isFirstRunEligible ? "75 min" : "90 min"}</strong>
            <p>{isFirstRunEligible ? "One small, focused start is enough to build momentum today." : "A focused block, followed by space to reset."}</p>
          </div>
        </section>

        <section className="home-launch-section" aria-labelledby="launch-title">
          <div className="home-section-intro">
            <div><p className="home-kicker">{isFirstRunEligible ? "Other ways to move" : "If you need another path"}</p><h2 id="launch-title">{isFirstRunEligible ? "Keep these close" : "Keep moving"}</h2></div>
            <p>{isFirstRunEligible ? "Your first Sprint is the place to begin. These stay available whenever you need them." : "Everything else is still close by."}</p>
          </div>
          <div className={isFirstRunEligible ? "home-secondary-links" : "home-action-grid"} role={isFirstRunEligible ? "navigation" : undefined} aria-label={isFirstRunEligible ? "Other destinations" : undefined}>
            {ACTIONS.filter((action) => action.key !== "sprint" && (!action.gated || plansEnabled)).map((action) => (
              <button type="button" key={action.tab} onClick={() => pickAction(action)} className={isFirstRunEligible ? "home-secondary-link" : "home-action"} data-testid={`home-action-${action.tab.toLowerCase().replace(/\s+/g, "-")}`}>
                <span className="home-action-icon"><Icon name={action.icon} /></span>
                <span className="home-action-copy"><span className="home-action-eyebrow">{action.eyebrow}</span><strong>{action.title}</strong><span>{action.description}</span></span>
                <span className="home-action-arrow"><Icon name="arrow" size={18} /></span>
              </button>
            ))}
          </div>
        </section>

        <div className="home-progress-layout">
          <section aria-labelledby="personal-progress-title">
            <div className="home-section-heading"><div><p className="home-kicker">A little momentum, made visible</p><h2 id="personal-progress-title">Your progress</h2></div><button type="button" className="home-text-button" onClick={() => go("Dashboard")} data-testid="home-view-progress">View details <Icon name="arrow" size={15} /></button></div>
            {personalStatsLoading ? <LoadingStats isDarkMode={isDarkMode} /> : !personalStats ? (
              <div className={`home-stats-panel ${isDarkMode ? "home-dark-card" : ""}`} role="status">
                <div className="home-community-state">
                  <p className="home-state-title">Your progress is unavailable right now.</p>
                  <p>Take the next step anyway. Your work will be here when the connection catches up.</p>
                </div>
              </div>
            ) : (
              <div className={`home-stats-panel ${isDarkMode ? "home-dark-card" : ""}`}>
                <div className="home-progress-ribbon"><span className="home-ribbon-dot" /> Today is already in motion</div>
                <div className="home-stat-grid home-personal-stat-grid">
                  <Stat label="Open commitments" value={openCommitments} note={openCommitments === 0 ? "Your slate is clear" : "Ready for a next move"} accent={openCommitments > 0} isDarkMode={isDarkMode} />
                  <Stat label="Sprints today" value={sprintsToday} note={sprintsToday === 0 ? "Your first block is waiting" : "Focused time, well spent"} accent={sprintsToday > 0} isDarkMode={isDarkMode} />
                  <Stat label="Day streak" value={streak} note={streak === 0 ? "Today can be day one" : streak === 1 ? "You showed up today" : "Keep the rhythm going"} accent={streak > 0} isDarkMode={isDarkMode} />
                  <Stat label="Lifetime sprints" value={lifetimeSprints} note={lifetimeSprints === 0 ? "Your first one is waiting" : "Blocks completed"} isDarkMode={isDarkMode} />
                  <Stat label="Commitments complete" value={`${completionRate}%`} note={`${completedCommitments} of ${totalCommitments} completed`} accent={completionRate > 0} isDarkMode={isDarkMode} />
                </div>
              </div>
            )}
          </section>

          <section className="home-community" aria-labelledby="community-title">
            <div className="home-section-heading"><div><p className="home-kicker">A wider rhythm</p><h2 id="community-title">Members in motion</h2></div>{onRefreshSiteStats && <button type="button" className="home-icon-button" onClick={onRefreshSiteStats} aria-label="Refresh member progress" title="Refresh member progress"><Icon name="refresh" size={17} /></button>}</div>
            <div className={`home-community-card ${isDarkMode ? "home-dark-card" : ""}`}>
              {siteLoading ? <div className="home-community-state" aria-busy="true"><span className="home-skeleton home-skeleton-circle" /><span className="home-skeleton home-skeleton-line wide" /><span className="home-skeleton home-skeleton-line" /></div>
                : siteUnavailable ? <div className="home-community-state"><p className="home-state-title">Member progress is taking a pause.</p><p>We could not load the shared rhythm right now.</p>{onRefreshSiteStats && <button type="button" className="home-retry" onClick={onRefreshSiteStats}>Try again <Icon name="refresh" size={14} /></button>}</div>
                : <div className="home-community-ready"><p className="home-empty-note">{siteIsEmpty ? "The shared rhythm is just beginning." : <BrandText>Aggregate completed work across UpSprint.io.</BrandText>}</p><div className="home-stat-grid home-site-stat-grid">
                   <Stat label="Commitments completed" value={completedSiteCommitments.toLocaleString()} note={siteIsEmpty ? "No commitments yet" : "Meaningful work finished"} isDarkMode={isDarkMode} />
                  <Stat label="Sprints completed" value={totalSprints.toLocaleString()} note={siteIsEmpty ? "No sprints yet" : "Focused blocks finished"} accent={totalSprints > 0} isDarkMode={isDarkMode} />
                  <Stat label="Focus hours" value={focusHours.toLocaleString()} note={siteIsEmpty ? "No focus hours yet" : "Time spent with intention"} accent={focusHours > 0} isDarkMode={isDarkMode} />
                </div></div>}
            </div>
          </section>
        </div>

        <footer className="home-footer"><span className="home-footer-line" /><p>Progress is not a performance. It is a practice.</p><span className="home-footer-line" /></footer>
      </div>
    </main>
  );
};

export default AuthenticatedHomePage;