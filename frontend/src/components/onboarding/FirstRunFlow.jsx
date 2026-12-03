import React, { useEffect, useState } from 'react';
import { LogoMark } from '../Logo';
import SprintSetupChoices from './SprintSetupChoices';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';

const API_URL = process.env.REACT_APP_BACKEND_URL;
const ACTION = 'var(--app-action)';
const FIRST_RUN_TEST_IDS = {
  input: 'first-run-task-input',
  duration: (minutes) => `first-run-chip-${minutes}`,
  start: 'first-run-start-btn',
  alone: 'first-run-choice-alone',
  aloneLabel: 'first-run-sprint-alone',
  invite: 'first-run-choice-invite',
  community: 'first-run-choice-community',
  joinRoom: 'first-run-join-room',
  inviteError: 'first-run-invite-error',
  back: 'first-run-back',
};

/* A deliberately small hand-off: one commitment, one way to focus. */
const FirstRunFlow = ({ user, partnerOrg = null, showPoweredBy = false, initialTaskName = '', initialCommitmentId = null, initialRoomChoice = null, commitments = [], onCancel, onSkip, onLaunch, onJoinRoom, onCreateInviteRoom }) => {
  const [screen, setScreen] = useState(null);
  const [statusError, setStatusError] = useState(false);
  const [coachingMessage, setCoachingMessage] = useState('');
  const [coachingBusy, setCoachingBusy] = useState(false);
  const partnerColor = /^#[0-9a-f]{6}$/i.test(partnerOrg?.primary_color || "") ? partnerOrg.primary_color : "#043B87";

  useEffect(() => {
    let cancelled = false;
    const token = localStorage.getItem('ultradia-token');
    fetch(`${API_URL}/api/coaching/status`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        const status = String(data?.status || data?.coaching_status || '').toLowerCase();
        const skip = ['active', 'approved', 'invited', 'pending', 'requested'].includes(status)
          || data?.is_active || data?.is_invited || data?.request_pending;
        setScreen(skip ? 1 : 0);
      })
      .catch(() => { if (!cancelled) { setStatusError(true); setScreen(1); } });
    return () => { cancelled = true; };
  }, []);

  const answerCoaching = async (isClient) => {
    if (!isClient) { setScreen(1); return; }
    setCoachingBusy(true);
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/coaching/status/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'We could not send that request yet.');
      setCoachingMessage(`Your request is pending. Peter will verify your coaching relationship. You can keep using ${partnerOrg?.slug === 'fulton-grace' ? 'Fulton Grace Focus' : 'UpSprint'} normally.`);
      setScreen(1);
    } catch (error) {
      setCoachingMessage(error.message);
    } finally { setCoachingBusy(false); }
  };

  const firstName = (user?.name || '').trim().split(/\s+/)[0];

  return (
    <div
      className="sprint-setup-screen min-h-screen flex flex-col items-center justify-center bg-[var(--bg-primary)] px-5 py-10 sm:px-6"
      data-testid="first-run-flow"
      data-partner-brand={partnerOrg ? "brokerage" : undefined}
      style={partnerOrg ? { "--app-action": partnerColor, "--app-action-hover": "#032F6D", "--app-action-rgb": "4 59 135", "--app-action-dim": "rgba(4, 59, 135, 0.12)", "--accent": partnerColor, "--accent-dim": "rgba(4, 59, 135, 0.12)" } : undefined}
    >
      <div className="fixed inset-x-0 top-0 z-10 mx-auto flex max-w-3xl justify-end px-5 pt-4">
        <button type="button" onClick={onSkip || onCancel} data-testid="first-run-skip" className="rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text-secondary)] shadow-sm">
          Skip walkthrough
        </button>
      </div>
      {partnerOrg?.logo_url ? <div className="mb-7 flex flex-col items-center">
        <img src={partnerOrg.logo_url} alt={partnerOrg.name || "Fulton Grace Focus"} className="h-12 w-[110px] rounded-md border border-[#e8e4dc] bg-[#FAFAFA] p-1 object-contain" />
        <PoweredByUpSprint className="mt-1 text-[10px] leading-4" />
      </div> : <LogoMark className="mb-7 h-12 w-12 text-[var(--app-action)]" />}
      {!partnerOrg && showPoweredBy && <PoweredByUpSprint className="mb-7 text-[10px]" />}
        <div className="w-full max-w-md">
          <SprintSetupChoices
            userId={user?.id}
            isFirstSprint
            initialTaskName={initialTaskName}
            initialCommitmentId={initialCommitmentId}
            initialRoomChoice={initialRoomChoice}
            commitments={commitments}
            onLaunch={onLaunch}
            onJoinRoom={onJoinRoom}
            onCreateInviteRoom={onCreateInviteRoom}
            setupHeading={firstName ? `${firstName}, choose your Commitment` : 'Choose your first Commitment'}
            setupBefore={(
              <>
                <aside className="mb-5 rounded-2xl border border-[var(--app-action)]/25 bg-[var(--app-action-dim)] px-4 py-3 text-sm leading-6 text-[var(--text-secondary)]" role="status" data-testid="member-walkthrough-callout">
                  Choose an open Commitment or add one, then choose a private Sprint or a Room. Recovery is part of the fixed 75-minute rhythm. When your Sprint ends, mark the Commitment complete if you finished it.
                </aside>
                {coachingMessage && <p className="mb-5 rounded-lg bg-[var(--section-tint)] p-3 text-sm text-[var(--text-secondary)]" role="status" data-testid="coaching-request-confirmation">{coachingMessage}</p>}
              </>
            )}
            setupFooter={(
              <>
                {(screen === 0 || statusError) && (
                  <details className="mt-5 text-sm text-[var(--text-secondary)]">
                    <summary className="cursor-pointer py-2">Private coaching access</summary>
                    {statusError ? (
                      <p>We could not check coaching status. Your Sprint is still available. <button type="button" className="underline" onClick={() => window.location.reload()}>Retry</button></p>
                    ) : (
                      <div className="mt-3" data-testid="coaching-client-question">
                        <p className="mb-3">Are you currently a coaching client with Peter?</p>
                        <div className="grid grid-cols-2 gap-3">
                          <button type="button" disabled={coachingBusy} onClick={() => answerCoaching(true)} data-testid="coaching-answer-yes" className="rounded-xl py-3 font-semibold text-white" style={{ backgroundColor: ACTION }}>{coachingBusy ? 'Sending…' : 'Request access'}</button>
                          <button type="button" disabled={coachingBusy} onClick={() => answerCoaching(false)} data-testid="coaching-answer-no" className="rounded-xl border py-3 font-semibold" style={{ borderColor: ACTION, color: ACTION }}>Not now</button>
                        </div>
                      </div>
                    )}
                  </details>
                )}
                {onCancel && <button type="button" onClick={onCancel} data-testid="first-run-cancel" className="mt-4 w-full py-2 text-sm font-semibold text-[var(--text-secondary)]">Back to Today</button>}
              </>
            )}
            testIds={FIRST_RUN_TEST_IDS}
          />
        </div>
    </div>
  );
};

export default FirstRunFlow;