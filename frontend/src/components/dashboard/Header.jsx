import { useEffect, useRef, useState } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import { useLocation, useNavigate } from 'react-router-dom';
import DashboardSwitcher from '@/components/DashboardSwitcher';
import { showsDashboardSwitcher } from '@/lib/dashboardSwitcherAccess';
import TrialPill from '../TrialPill';
import useMemberMessageUnread from '@/hooks/useMemberMessageUnread';
import { requestSprintGuide } from '@/utils/requestSprintGuide';
import { shouldShowTrialPrompts } from '@/pages/partnerProgramUtils';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';
import { isSoberFoundersHost } from '@/lib/soberFounders';
import { authFetch } from '@/lib/queryClient';
import { buildShareInvite, shareInvite } from '@/lib/shareApp';
import { useAppInstall } from '@/lib/appInstall';
import { toast } from '@/lib/toast';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { brandForOrganization } from '@/lib/siteBrand';
import { Download, MessageSquare, Plus, Share2 } from 'lucide-react';
import { usePreviewFeatureFlag } from '@/lib/featureFlags';
import { createPortal } from 'react-dom';

export const TAB_LABELS = Object.freeze({
  Focus: 'Today', Commitments: 'Commitments', Dashboard: 'Progress',
  'Sprint Rooms': 'Rooms', Circle: 'Circle', Profile: 'Profile', Settings: 'Preferences',
  Integrations: 'Integrations', Billing: 'Billing', Schedule: 'Schedule',
  Messages: 'Messages', Projects: 'Projects', Plans: 'Plans', Admin: 'Admin',
});
export const MAIN_TAB_KEYS = ['Focus', 'Sprint Rooms', 'Circle', 'Dashboard'];
export const OVERFLOW_TAB_KEYS = ['Commitments', 'Profile', 'Settings', 'Integrations', 'Billing',
  'Schedule', 'Messages', 'Projects', 'Plans'];

export default function Header({
  activeTab, setActiveTab, isDarkMode, setIsDarkMode, isDoNotDisturb,
  setIsDoNotDisturb, user, onLogout, onOpenVoiceInput, onOpenShareStreak,
  onReplayWalkthrough, walkthroughMessage, walkthroughSaveError, onRetryWalkthroughSave,
  onOpenFeedback, activePartnerOrg, fultonGraceMembershipRole,
  // One-screen Today: Today plus the avatar account menu is the whole nav.
  oneScreen = false, wideToday = false, leader = false, onOpenSheet, onOpenPanel, onOpenOutreachNotes,
  timerFirst = false, todayControlsTarget = null,
}) {
  const [menu, setMenu] = useState(false);
  const menuOpeningElement = useRef(null);
  const menuPanelRef = useRef(null);
  const toggleMenu = (event) => {
    if (menu) {
      setMenu(false);
      return;
    }
    menuOpeningElement.current = event.currentTarget;
    setMenu(true);
  };
  const closeMenu = () => {
    setMenu(false);
    requestAnimationFrame(() => {
      if (menuOpeningElement.current?.isConnected) {
        menuOpeningElement.current.focus({ preventScroll: true });
        return;
      }
      const accountMenuTrigger = document.querySelector(
        'button[aria-label="Account menu"], button[aria-label="More navigation and account"], [data-testid="mobile-more-btn"]'
      );
      if (accountMenuTrigger) accountMenuTrigger.focus({ preventScroll: true });
      else {
        const main = document.querySelector('main');
        if (main) {
          if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
          main.focus({ preventScroll: true });
        }
      }
    });
  };
  const closeMenuRef = useRef(closeMenu);
  closeMenuRef.current = closeMenu;
  useEffect(() => {
    if (!menu) return undefined;
    const frame = window.requestAnimationFrame(() => {
      menuPanelRef.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenuRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);
  const siteBrand = brandForOrganization(activePartnerOrg, useSiteBrand());
  const outreachNotesEnabled = usePreviewFeatureFlag('outreach_notes', String(user?.user_id || ''));
  const [hasScrolled, setHasScrolled] = useState(false);
  const appInstall = useAppInstall();
  const [helpOpen, setHelpOpen] = useState(false);
  const navigateRoute = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const updateScrolled = () => setHasScrolled(window.scrollY > 0);
    updateScrolled();
    window.addEventListener('scroll', updateScrolled, { passive: true });
    return () => window.removeEventListener('scroll', updateScrolled);
  }, []);
  const oneDayExperience = activeTab === 'OneDay Community'
    || location.pathname.startsWith('/oneday')
    || window.location.hostname === 'oneday.upsprint.io';
  const soberFoundersExperience = activePartnerOrg?.slug === 'sober-founders'
    || isSoberFoundersHost();
  const fultonGraceSite = isFultonGraceHost();
  const fultonGraceRole = String(fultonGraceMembershipRole || '').toLowerCase();
  const fultonGraceDashboardLabel = fultonGraceRole === 'admin'
    ? 'Leadership'
    : fultonGraceRole === 'mentor' ? 'My agents' : null;
  const brokerageBrand = !oneDayExperience && activePartnerOrg?.program_style === 'brokerage' ? activePartnerOrg : null;
  const brokerageColor = brandForOrganization(brokerageBrand, siteBrand).accentColor;
  const unread = useMemberMessageUnread();
  // Share app (2-click rule: Share, then pick an app in the share sheet).
  // The referral code is loaded ahead of time so the share sheet opens inside
  // the tap; phones refuse share requests that wait on the network first.
  const shareUserId = user?.user_id || user?.id || '';
  const [referralCode, setReferralCode] = useState(() => {
    try { return shareUserId ? sessionStorage.getItem(`upsprint-referral-code:${shareUserId}`) || '' : ''; } catch { return ''; }
  });
  useEffect(() => {
    if (!shareUserId || referralCode) return undefined;
    let cancelled = false;
    Promise.resolve()
      .then(() => authFetch('/api/referral/me'))
      .then((data) => {
        const code = String(data?.referral_code || '');
        if (cancelled || !code) return;
        setReferralCode(code);
        try { sessionStorage.setItem(`upsprint-referral-code:${shareUserId}`, code); } catch { /* private mode */ }
      })
      .catch(() => { /* Share still works without attribution. */ });
    return () => { cancelled = true; };
  }, [shareUserId, referralCode]);
  const shareProgram = fultonGraceSite || activePartnerOrg?.slug === 'fulton-grace'
    ? 'fulton-grace'
    : soberFoundersExperience ? 'sober-founders' : null;
  // Shown on the button itself so the confirmation also appears while
  // Do Not Disturb hides ordinary toasts. It answers the tap directly.
  const [linkCopied, setLinkCopied] = useState(false);
  useEffect(() => {
    if (!linkCopied) return undefined;
    const timer = window.setTimeout(() => setLinkCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [linkCopied]);
  const shareApp = async () => {
    setMenu(false);
    setHelpOpen(false);
    const result = await shareInvite(buildShareInvite({ user, program: shareProgram, referralCode }));
    if (result === 'copied') setLinkCopied(true);
    else if (result === 'failed') toast.error('Sharing is not available here. Copy the address from your browser instead.');
  };
  // 2-click rule: partner members ask their mentor for help straight from the
  // Help menu (Help, type, Send) instead of finding the program page form.
  const helpOrgId = activePartnerOrg?.organization_id || '';
  const canAskHelp = Boolean(helpOrgId) && !oneDayExperience
    && (activePartnerOrg?.slug !== 'fulton-grace' || fultonGraceRole === 'member');
  const [helpMessage, setHelpMessage] = useState('');
  const [helpStatus, setHelpStatus] = useState({ state: 'idle', text: '' });
  const sendHelp = async (event) => {
    event.preventDefault();
    const message = helpMessage.trim();
    if (!message || helpStatus.state === 'sending') return;
    setHelpStatus({ state: 'sending', text: '' });
    try {
      await authFetch(`/api/partner-organizations/${encodeURIComponent(helpOrgId)}/help-requests`, { method: 'POST', body: JSON.stringify({ message }) });
      setHelpMessage('');
      setHelpStatus({ state: 'sent', text: 'Sent. Your mentor will reply on your program page.' });
    } catch {
      setHelpStatus({ state: 'error', text: 'That request could not be sent. Try again.' });
    }
  };
  useEffect(() => {
    if (!brokerageBrand) return undefined;
    const previousTitle = document.title;
    document.title = brokerageBrand.slug === 'fulton-grace' ? 'Fulton Grace Focus' : `${brokerageBrand.name} · Focus`;
    return () => { document.title = previousTitle; };
  }, [brokerageBrand?.organization_id, brokerageBrand?.name]);
  const navigate = (key) => {
    setMenu(false);
    if (key === 'Admin') {
      if (user?.is_admin) navigateRoute('/admin');
      return;
    }
    setActiveTab(key);
  };
  const active = key => activeTab === key || (key === 'Focus' && activeTab === 'Home');
  const item = (key, mobile = false) => <button key={key}
    data-testid={`${mobile ? 'mobile-nav' : 'nav'}-${TAB_LABELS[key].toLowerCase()}`}
    aria-current={active(key) ? 'page' : undefined} onClick={() => navigate(key)}
    style={active(key) && brokerageBrand ? { backgroundColor: brokerageColor } : undefined}
    className={`min-h-11 rounded-full px-3 py-2 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] ${mobile ? '' : 'lg:px-4 lg:text-[15px]'} ${active(key) ? 'bg-[var(--ink)] font-semibold text-white' : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)]'}`}>
    {TAB_LABELS[key]}
  </button>;
  // Flagged accounts: account items open sheets over Today.
  const sheetItem = (sheet, label, testId) => <button key={sheet} type="button"
    data-testid={testId} onClick={() => { setMenu(false); onOpenSheet?.(sheet); }}
    className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]">
    {label}{sheet === 'messages' && unread > 0 ? ` (${unread})` : ''}
  </button>;
  const leadershipLabel = fultonGraceDashboardLabel || 'Leadership';
  const accountItem = (key) => <button key={key}
    data-testid={`mobile-more-${key.toLowerCase()}`} onClick={() => navigate(key)}
    aria-current={active(key) ? 'page' : undefined}
    className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]">
    {TAB_LABELS[key]}{key === 'Messages' && unread > 0 ? ` (${unread})` : ''}
  </button>;
  const fultonGraceDashboardItem = (mobile = false) => fultonGraceDashboardLabel && (
    <button
      key="fulton-grace-dashboard"
      type="button"
      data-testid={mobile ? 'mobile-more-fulton-grace-dashboard' : 'nav-fulton-grace-dashboard'}
      onClick={() => { setMenu(false); navigateRoute('/program/fulton-grace'); }}
      className={mobile
        ? 'block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)]'
        : 'min-h-11 rounded-full px-3 py-2 text-sm font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)] lg:px-4 lg:text-[15px]'}
    >
      {fultonGraceDashboardLabel}
    </button>
  );
  // Same launch path as the (retired in-shell) floating Sprint button.
   const showStartSprint = !oneDayExperience && !active('Focus');
  const accountInitial = (user?.name || user?.email || '').trim().charAt(0).toUpperCase();
  // The owner's dashboard switcher pill sits beside the logo. On phones the
  // logo mark alone leaves room for it and the Share button.
  const compactBrand = !oneDayExperience && showsDashboardSwitcher(user);
  const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]';
  // Keep the controls and their handlers mounted once. On Today their DOM lives
  // below the work area, preserving direct access instead of adding menu levels.
  const utilities = (content) => timerFirst
    ? (todayControlsTarget ? createPortal(content, todayControlsTarget) : null)
    : content;

  return <>
    <header className={`sticky top-0 z-[80] h-14 border-b bg-[var(--surface)] transition-colors ${hasScrolled ? 'border-[var(--border-light)]' : 'border-transparent'}`} data-testid="header">
      {/* Tells install-app.js the Account menu offers "Install app", so no floating button. */}
      <span hidden data-install-slot="" />
      <div data-testid="header-column" className={`mx-auto flex h-full max-w-[640px] ${oneScreen && wideToday ? 'lg:max-w-[1120px]' : ''} items-center gap-3 px-6 sm:px-8 lg:gap-6`}>
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 flex-col items-start">
            <button onClick={() => navigate('Focus')} aria-label={`${siteBrand.displayName} home`} className={`flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-full ${focusRing}`}>
              <span className="flex min-w-0 items-center gap-2">
                <img src={siteBrand.logo} alt="" className="h-8 w-auto max-w-[72px] shrink-0 rounded-md bg-white p-1 object-contain sm:max-w-[92px]" />
                <span className={`min-w-0 truncate text-left font-heading text-sm font-semibold leading-5 text-[var(--ink)] sm:text-base ${compactBrand ? 'hidden sm:inline' : ''}`} data-testid="active-partner-brand">
                  {siteBrand.displayName}
                </span>
              </span>
            </button>
          </div>
          {!oneDayExperience && utilities(<DashboardSwitcher user={user} variant="pill" />)}
        </div>
        <div className={`ml-auto flex items-center gap-2 ${oneScreen ? '' : 'lg:ml-0'}`}>
          {utilities(<>
          {shouldShowTrialPrompts(brokerageBrand) && <TrialPill user={user} onOpenReferral={onOpenShareStreak} />}
          <button onClick={() => setIsDoNotDisturb?.(!isDoNotDisturb)} data-testid="dnd-toggle" aria-pressed={isDoNotDisturb}
            className={`${timerFirst ? 'min-h-11' : 'hidden sm:block'} rounded-full px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--ink)] ${focusRing}`}>{isDoNotDisturb ? 'Notifications off' : 'Notifications on'}</button>
          <button type="button" onClick={shareApp} aria-label="Share app" data-testid="header-share"
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#DCDCE4] bg-[var(--surface)] px-2.5 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--ink)] min-[380px]:px-3 ${focusRing}`}>
            <Share2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span className={linkCopied ? 'inline' : brokerageBrand ? 'hidden sm:inline' : 'hidden min-[380px]:inline'} role="status" data-testid="header-share-label">{linkCopied ? 'Link copied' : 'Share'}</span>
          </button>
          <button type="button" onClick={() => { setHelpOpen(value => !value); setMenu(false); }}
            aria-expanded={helpOpen} aria-controls="header-help-menu" data-testid="header-help"
            className={`min-h-11 rounded-full border border-[#DCDCE4] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--ink)] ${focusRing}`}>
            Help
          </button>
          {showStartSprint && (
            <button type="button" onClick={() => { setMenu(false); setHelpOpen(false); requestSprintGuide(navigateRoute); }}
              aria-label="Start a Sprint" data-testid="nav-start-sprint" data-walkthrough-target="nav-start-sprint"
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-app-action px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-app-action-hover sm:px-4 ${focusRing}`}>
              <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Start a Sprint</span>
            </button>
          )}
          {oneScreen && unread > 0 && (
            <button type="button" onClick={() => { setMenu(false); setHelpOpen(false); onOpenSheet?.('messages'); }}
              aria-label={`Messages, ${unread} unread`} data-testid="header-messages-badge"
              className={`relative inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--section-tint)] ${focusRing}`}>
              <MessageSquare className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              <span className="absolute right-1 top-1 min-w-[1.1rem] rounded-full bg-app-action px-1 text-center text-[10px] font-bold leading-[1.1rem] text-white" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>
            </button>
          )}
          </>)}
          <button onClick={toggleMenu} aria-expanded={menu} aria-controls="mobile-more-panel" aria-label={oneScreen ? 'Account menu' : 'More navigation and account'}
            data-testid="settings-menu-btn"
            className={`flex h-11 min-w-11 items-center justify-center rounded-full bg-[var(--ink)] px-2 py-2 text-[13px] font-semibold text-[var(--surface)] ${focusRing}`}>
            {accountInitial || 'More'}
          </button>
        </div>
      </div>
      {helpOpen && utilities(
        <div id="header-help-menu" className={`${timerFirst ? 'basis-full' : 'absolute right-3 top-[calc(100%+0.5rem)] z-[82]'} w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-xl`} data-testid="header-help-menu">
          <p className="text-sm font-semibold">Need a quick refresher?</p>
          <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">Replay the walkthrough at any time. It will wait until your Sprint or Room is clear.</p>
          {walkthroughMessage && <p role="status" className="mt-2 text-xs leading-5 text-[var(--text-secondary)]" data-testid="walkthrough-help-message">{walkthroughMessage}</p>}
          {walkthroughSaveError && (
            <div className="mt-3 rounded-xl bg-[var(--section-tint)] p-3" data-testid="walkthrough-save-error">
              <p className="text-xs leading-5 text-[var(--status-error)]">Your choice could not be saved. It may not sync to your other devices yet.</p>
              <button type="button" onClick={onRetryWalkthroughSave} data-testid="walkthrough-retry-save" className="mt-2 text-xs font-semibold text-app-action underline underline-offset-2">Retry save</button>
            </div>
          )}
          <button type="button" onClick={() => { setHelpOpen(false); onReplayWalkthrough?.(); }}
            data-testid="help-replay-walkthrough" className="mt-3 min-h-10 w-full rounded-xl bg-app-action px-4 py-2 text-sm font-semibold text-white">
            Replay walkthrough
          </button>
          {canAskHelp && (
            <form onSubmit={sendHelp} className="mt-4 border-t border-[var(--border-light)] pt-4" data-testid="header-help-ask">
              <label htmlFor="header-help-message" className="text-sm font-semibold">Ask your mentor</label>
              <textarea id="header-help-message" value={helpMessage} onChange={(event) => setHelpMessage(event.target.value)} rows={3}
                placeholder="What would be useful right now?" data-testid="header-help-message"
                className="mt-2 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-3 text-sm text-[var(--ink)]" />
              {helpStatus.text && <p role={helpStatus.state === 'error' ? 'alert' : 'status'} className={`mt-1 text-xs ${helpStatus.state === 'error' ? 'text-[var(--status-error)]' : 'text-[var(--text-secondary)]'}`}>{helpStatus.text}</p>}
              <button type="submit" disabled={!helpMessage.trim() || helpStatus.state === 'sending'} data-testid="header-help-send"
                className="mt-2 min-h-11 w-full rounded-xl border border-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50">
                {helpStatus.state === 'sending' ? 'Sending…' : 'Send'}
              </button>
            </form>
          )}
        </div>
      )}
    </header>
    {!oneScreen && <nav className="mx-auto hidden min-h-14 w-full max-w-[640px] items-center gap-1 px-6 sm:px-8 lg:flex" data-testid="main-nav">{MAIN_TAB_KEYS.map(key => item(key))}{fultonGraceDashboardItem()}</nav>}
    {menu && <>
      <button type="button" aria-label="Close menu" data-testid="mobile-more-sheet-overlay"
        tabIndex={-1} onClick={closeMenu} className="fixed inset-0 z-[80] bg-black/20" />
      <div id="mobile-more-panel" ref={menuPanelRef} role="region" aria-label="Navigation and account" data-testid="mobile-more-sheet"
        className="fixed top-16 z-[81] max-h-[calc(100dvh-8rem)] w-64 overflow-y-auto rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-2 text-[var(--ink)] shadow-xl"
        style={{ right: 'max(24px, calc((100vw - 640px) / 2 + 32px))' }}>
        <div className="relative flex min-h-14 items-center px-3 pr-14">
          <span className="text-sm font-semibold">Account</span>
          <PopupCloseButton onClose={closeMenu} label="Close account menu" />
        </div>
        {oneScreen ? <>
          {leader && <button key="leadership" type="button" data-testid="account-menu-leadership"
            onClick={() => { setMenu(false); onOpenPanel?.('team'); }}
            className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)]">{leadershipLabel}</button>}
          {sheetItem('schedule', 'Schedule', 'account-menu-schedule')}
          {sheetItem('plans', 'Plans', 'account-menu-plans')}
          {sheetItem('projects', 'Projects', 'account-menu-projects')}
          <div className="my-1 border-t border-[var(--border-light)]" aria-hidden="true" />
          {sheetItem('settings', 'Settings', 'account-menu-settings')}
          {sheetItem('profile', 'Profile', 'account-menu-profile')}
          {sheetItem('messages', 'Messages', 'account-menu-messages')}
          {sheetItem('billing', 'Billing', 'account-menu-billing')}
        </> : <>
          {OVERFLOW_TAB_KEYS.map(accountItem)}
          {fultonGraceDashboardItem(true)}
        </>}
        {outreachNotesEnabled && <button type="button" data-testid="account-menu-outreach-notes"
          onClick={() => { setMenu(false); onOpenOutreachNotes?.(); }}
          className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]">Private notes</button>}
        {!fultonGraceSite && <button className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]"
          onClick={() => { setMenu(false); navigateRoute('/group-spaces'); }}>Your organization’s Rooms</button>}
        {appInstall && (
          <button type="button" data-testid="menu-install-app"
            onClick={() => { setMenu(false); appInstall.install(); }}
            className="flex min-h-11 w-full items-center gap-2 rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]">
            <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Install app
          </button>
        )}
        <button className="block min-h-11 w-full px-4 py-3 text-left text-sm" onClick={() => setIsDarkMode(!isDarkMode)} aria-pressed={isDarkMode}>Dark mode</button>
        {!oneDayExperience && user?.is_admin && accountItem('Admin')}
        {brokerageBrand?.slug && brokerageBrand.slug !== 'fulton-grace' && (
          <button type="button" data-testid="menu-active-partner-program"
            onClick={() => { setMenu(false); navigateRoute(`/program/${brokerageBrand.slug}`); }}
            className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]">
            {brokerageBrand.name} program & Leadership
          </button>
        )}
        {onOpenFeedback && (
          <button className="block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm hover:bg-[var(--section-tint)]"
            data-testid="mobile-more-feedback"
            onClick={() => { setMenu(false); onOpenFeedback(); }}>Give feedback</button>
        )}
        <button onClick={() => { setMenu(false); onLogout(); }} className="block min-h-11 w-full px-4 py-3 text-left text-sm">Sign out</button>
      </div>
    </>}
    {!oneScreen && <nav className="fixed inset-x-0 bottom-0 z-[70] flex items-center justify-around border-t border-[var(--border-light)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] lg:hidden" data-testid="mobile-nav">
      {MAIN_TAB_KEYS.map(key => item(key, true))}
      <button onClick={toggleMenu} aria-expanded={menu} aria-controls="mobile-more-panel" data-testid="mobile-more-btn" className="min-h-12 px-2 text-sm">More</button>
    </nav>}
  </>;
}
