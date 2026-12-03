import { LogoMark } from '../Logo';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';
import SprintSetupChoices from './SprintSetupChoices';

const GUIDE_TEST_IDS = {
  input: 'sprint-guide-task-input',
  duration: (minutes) => `sprint-guide-duration-${minutes}`,
  start: 'sprint-guide-start',
  alone: 'sprint-guide-alone',
  invite: 'sprint-guide-invite',
  community: 'sprint-guide-community',
  inviteError: 'sprint-guide-invite-error',
  back: 'sprint-guide-back',
};

const SprintLaunchGuide = ({
  userId,
  partnerOrg = null,
  showPoweredBy = false,
  initialTaskName = '',
  initialCommitmentId = null,
  initialRoomChoice = null,
  commitments = [],
  onCancel,
  onLaunch,
  onStartSolo,
  onCreateInviteRoom,
  onJoinRoom,
}) => {
  const partnerColor = /^#[0-9a-f]{6}$/i.test(partnerOrg?.primary_color || "") ? partnerOrg.primary_color : "#043B87";
  return (
    <div
      className="sprint-setup-screen min-h-screen bg-[var(--bg-primary)] px-5 py-10 sm:px-6"
      data-testid="sprint-launch-guide"
      data-partner-brand={partnerOrg ? "brokerage" : undefined}
      style={partnerOrg ? { "--app-action": partnerColor, "--app-action-hover": "#032F6D", "--app-action-rgb": "4 59 135", "--app-action-dim": "rgba(4, 59, 135, 0.12)", "--accent": partnerColor, "--accent-dim": "rgba(4, 59, 135, 0.12)" } : undefined}
    >
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-md flex-col justify-center">
        {partnerOrg?.logo_url ? <div className="mx-auto mb-7 flex flex-col items-center">
          <img src={partnerOrg.logo_url} alt={partnerOrg.name || "Fulton Grace Focus"} className="h-12 w-[110px] rounded-md border border-[#e8e4dc] bg-[#FAFAFA] p-1 object-contain" />
          <PoweredByUpSprint className="mt-1 text-[10px] leading-4" />
        </div> : <LogoMark className="mx-auto mb-7 h-12 w-12 text-[var(--app-action)]" />}
        {!partnerOrg && showPoweredBy && <PoweredByUpSprint className="mx-auto mb-7 text-[10px]" />}

        <SprintSetupChoices
          userId={userId}
          initialTaskName={initialTaskName}
          initialCommitmentId={initialCommitmentId}
          initialRoomChoice={initialRoomChoice}
          commitments={commitments}
          onLaunch={onLaunch}
           onStartSolo={onStartSolo}
          onCreateInviteRoom={onCreateInviteRoom}
          onJoinRoom={onJoinRoom}
          setupFooter={<button type="button" onClick={onCancel} data-testid="sprint-guide-cancel" className="mt-4 w-full py-2 text-sm font-semibold text-[var(--text-secondary)]">Back to Today</button>}
          testIds={GUIDE_TEST_IDS}
        />
      </div>
    </div>
  );
};

export default SprintLaunchGuide;