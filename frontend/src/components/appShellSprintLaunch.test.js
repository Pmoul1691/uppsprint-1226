import fs from 'fs';
import path from 'path';

const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');

test('the year countdown has no popup, automatic trigger, or Progress entry point', () => {
  const shell = read('AppShell.jsx');
  const dashboard = read('DashboardPage.jsx');
  expect(shell).not.toMatch(/YearCountdownPopup|showCountdown|countdown-last-shown|onOpenCountdown/);
  expect(dashboard).not.toMatch(/computeCountdown|onOpenCountdown|open-countdown-btn|days left in/);
});

test('legacy Home entries use Today and authenticated starts use the shared guide', () => {
  const shell = read('AppShell.jsx');
  const focus = read('FocusPage.jsx');
  const coach = read('CoachPage.jsx');

  expect(shell).toContain('initialTab === "Home" ? "Focus" : initialTab');
  expect(shell).not.toContain('<AuthenticatedHomePage');
  expect(shell).not.toContain('showFeatureGuide=');
  expect(shell).toContain('shouldLaunchMemberFirstRun({');
  expect(shell).toContain('onRequestSprintLaunch={openSprintGuide}');
  expect(shell).toContain('<TimerPage isDarkMode={isDarkMode} onStartSprint={openSprintGuide} />');
  expect(shell).toContain('<CoachPage onStartSprint={openSprintGuide} />');
  expect(focus).toContain('launchCommitmentId = null, onRequestSprintLaunch');
  expect(focus).toContain('onRequestSprintLaunch });');
  expect(coach).not.toContain("'ultradia-autostart-sprint'");
  expect(coach).toContain('requestSprintLaunch(onStartSprint, title)');
});

test('the shared guide exposes the same three choices', () => {
  const guide = read('onboarding/SprintSetupChoices.jsx');

  expect(guide).toContain("'On my own'");
  expect(guide).toContain("'Invite others'");
  expect(guide).toContain("'Join a Room'");
  expect(guide).toContain('readSprintPreferences(userId)');
  expect(guide).toContain("['alone', 'invite', 'community'].includes(initialRoomChoice) ? initialRoomChoice : preferences.workMode");
  expect(guide).toContain("data-testid={testIds.start}");
  expect(guide).not.toContain('setStep(2)');
  expect(guide).not.toContain('Start a Sprint · Step 1 of 2');
});

test('Today uses one shared timer and task workspace', () => {
  const focus = read('FocusPage.jsx');
  const today = read('focus/TodayWorkspace.jsx');

  expect(focus).not.toContain('<CommitmentsList');
  expect(focus).not.toContain('<DayPlanCard');
  expect(focus).not.toContain('<PeopleDueTodayCard');
  expect(focus).not.toContain('<SprintRhythmBar');
  expect(focus).toContain('<TodayWorkspace');
  expect(today).toContain('data-testid="today-timer-panel"');
  expect(today).toContain('data-testid="today-start-sprint"');
  expect(today).toContain('data-testid="today-quick-add-input"');
});

test('the Commitments destination provides a direct way back to Today', () => {
  const shell = read('AppShell.jsx');

  expect(shell).toContain('data-testid="commitments-back-to-today"');
  expect(shell).toContain("setActiveTab && setActiveTab('Focus')");
  expect(shell).toContain('aria-label="Back to Today"');
});