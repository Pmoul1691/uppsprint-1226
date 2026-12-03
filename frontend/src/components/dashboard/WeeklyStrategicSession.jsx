import { useState, useEffect } from 'react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const SESSION_PHASES = [
  { id: 1, name: "Metrics Review", duration: 15, icon: "📊", description: "What did the numbers actually say this week? Not feelings. Data.", color: "bg-[var(--status-success)]" },
  { id: 2, name: "Challenge Analysis", duration: 20, icon: "🎯", description: "What's actually in the way? Honest diagnosis leads to effective treatment.", color: "bg-app-action" },
  { id: 3, name: "Strategic Planning", duration: 20, icon: "🧭", description: "What needs to change? What needs to continue? Strategic conversation.", color: "bg-app-action" },
  { id: 4, name: "Next Week's Commitments", duration: 15, icon: "✅", description: "Specific, measurable commitments. Not aspirations. Commitments.", color: "bg-[var(--status-success)]" },
];

const WeeklyStrategicSession = ({ isOpen, onClose, commitments, setCommitments }) => {
  const [currentPhase, setCurrentPhase] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(SESSION_PHASES[0].duration * 60);
  const [sessionData, setSessionData] = useState({
    metricsNotes: "",
    sprintCompletion: "",
    revenueActivities: "",
    challengeNotes: "",
    obstacles: ["", "", ""],
    strategyNotes: "",
    keepDoing: "",
    stopDoing: "",
    startDoing: "",
    nextWeekCommitments: ["", "", ""],
  });
  const [sessionComplete, setSessionComplete] = useState(false);

  useEffect(() => {
    let interval;
    if (isRunning && timeLeft > 0) {
      interval = setInterval(() => setTimeLeft(t => t - 1), 1000);
    } else if (timeLeft === 0 && isRunning) {
      // Auto-advance to next phase
      if (currentPhase < SESSION_PHASES.length - 1) {
        setCurrentPhase(p => p + 1);
        setTimeLeft(SESSION_PHASES[currentPhase + 1].duration * 60);
      } else {
        setIsRunning(false);
        setSessionComplete(true);
      }
    }
    return () => clearInterval(interval);
  }, [isRunning, timeLeft, currentPhase]);

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const startPhase = (phaseIndex) => {
    setCurrentPhase(phaseIndex);
    setTimeLeft(SESSION_PHASES[phaseIndex].duration * 60);
    setIsRunning(true);
  };

  const toggleTimer = () => setIsRunning(!isRunning);

  const updateObstacle = (index, value) => {
    const newObstacles = [...sessionData.obstacles];
    newObstacles[index] = value;
    setSessionData({ ...sessionData, obstacles: newObstacles });
  };

  const updateCommitment = (index, value) => {
    const newCommitments = [...sessionData.nextWeekCommitments];
    newCommitments[index] = value;
    setSessionData({ ...sessionData, nextWeekCommitments: newCommitments });
  };

  const saveCommitments = () => {
    const newCommitments = sessionData.nextWeekCommitments
      .filter(c => c.trim())
      .map((title, i) => ({
        id: Date.now() + i,
        title,
        description: "From Weekly Progress Sprint",
        priority: "High",
        due: "This Week",
        completed: false,
        cognitiveLoad: "high",
        sprintSlot: 1,
        estimatedMinutes: 45,
      }));
    setCommitments([...commitments, ...newCommitments]);
    onClose();
  };

  const totalTime = SESSION_PHASES.reduce((a, p) => a + p.duration, 0);
  const elapsedPhases = SESSION_PHASES.slice(0, currentPhase).reduce((a, p) => a + p.duration, 0);
  const currentPhaseProgress = ((SESSION_PHASES[currentPhase].duration * 60 - timeLeft) / (SESSION_PHASES[currentPhase].duration * 60)) * 100;
  const overallProgress = ((elapsedPhases + (SESSION_PHASES[currentPhase].duration * currentPhaseProgress / 100)) / totalTime) * 100;

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Weekly Progress Sprint"
      description="A 70-minute structured accountability session."
      overlayClassName="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4"
      className="bg-[var(--surface)] rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
      overlayTestId="strategic-session-modal"
      dismissOnOutside={false}
    >
        {/* Header */}
        <div className="bg-gradient-to-r from-app-action to-app-action-hover text-white p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-2xl font-bold">Weekly Progress Sprint</h2>
              <p className="text-white/80">70-minute structured accountability</p>
            </div>
            <button onClick={onClose} aria-label="Close Weekly Progress Sprint" className="text-white/70 hover:text-white p-2" data-testid="close-session-btn">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          {/* Progress bar */}
          <div className="space-y-2">
            <div className="flex justify-between text-sm text-white/80">
              <span>Overall Progress</span>
              <span>{Math.round(overallProgress)}%</span>
            </div>
            <div className="h-2 bg-white/20 rounded-full overflow-hidden">
              <div className="h-full bg-[var(--surface)] rounded-full transition-all duration-500" style={{ width: `${overallProgress}%` }} />
            </div>
          </div>
        </div>

        {/* Phase Navigation */}
        <div className="flex border-b border-[var(--border-light)]">
          {SESSION_PHASES.map((phase, i) => (
            <button key={phase.id} onClick={() => startPhase(i)} data-testid={`phase-${i + 1}-btn`}
              className={`flex-1 p-4 text-center transition-all ${
                currentPhase === i ? 'bg-[var(--section-tint)] border-b-2 border-app-action' : 'hover:bg-[var(--section-tint)]'
              } ${i < currentPhase ? 'text-[var(--status-success)]' : ''}`}>
              <span className="text-2xl">{i < currentPhase ? '✓' : phase.icon}</span>
              <p className={`text-sm font-medium mt-1 ${currentPhase === i ? 'text-app-action' : 'text-[var(--text-secondary)]'}`}>
                {phase.name}
              </p>
              <p className="text-xs text-[var(--text-light)]">{phase.duration} min</p>
            </button>
          ))}
        </div>

        {/* Timer Display */}
        <div className="bg-[var(--section-tint)] p-4 flex items-center justify-center gap-6">
          <div className={`text-4xl font-mono font-bold ${timeLeft < 60 ? 'text-[var(--status-error)]' : 'text-[var(--ink)]'}`}>
            {formatTime(timeLeft)}
          </div>
          <button onClick={toggleTimer} data-testid="session-timer-btn"
            className={`px-6 py-2 rounded-full font-medium transition-colors ${
              isRunning ? 'bg-[#ea4335]/15 text-[var(--status-error)] hover:bg-[#ea4335]/25' : 'bg-[#0F9D58]/15 text-[var(--status-success)] hover:bg-[#0F9D58]/25'
            }`}>
            {isRunning ? 'Pause' : 'Start'}
          </button>
        </div>

        {/* Phase Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {sessionComplete ? (
            <div className="text-center py-12" data-testid="session-complete">
              <div className="text-6xl mb-4">🎉</div>
              <h3 className="text-2xl font-bold text-[var(--ink)] mb-2">Sprint Complete!</h3>
              <p className="text-[var(--text-secondary)] mb-6">You've completed your Weekly Progress Sprint. Your Commitments have been captured.</p>
              <button onClick={saveCommitments} data-testid="save-commitments-btn"
                className="bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)] px-8 py-3 rounded-xl font-medium">
                Save Commitments & Close
              </button>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <div className="flex items-center gap-3 mb-2">
                  <span className={`w-10 h-10 rounded-full ${SESSION_PHASES[currentPhase].color} flex items-center justify-center text-white text-xl`}>
                    {SESSION_PHASES[currentPhase].icon}
                  </span>
                  <div>
                    <h3 className="text-xl font-bold text-[var(--ink)]">{SESSION_PHASES[currentPhase].name}</h3>
                    <p className="text-[var(--text-secondary)]">{SESSION_PHASES[currentPhase].description}</p>
                  </div>
                </div>
              </div>

              {/* Phase 1: Metrics Review */}
              {currentPhase === 0 && (
                <div className="space-y-4" data-testid="metrics-review-content">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-[var(--ink)] mb-1">Sprint Completion Rate</label>
                      <input type="text" placeholder="e.g., 4/6 sprints protected"
                        value={sessionData.sprintCompletion} onChange={(e) => setSessionData({...sessionData, sprintCompletion: e.target.value})}
                        className="w-full p-3 border border-[var(--border-light)] rounded-lg focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[var(--ink)] mb-1">Revenue Activities Executed</label>
                      <input type="text" placeholder="e.g., 35 contacts made"
                        value={sessionData.revenueActivities} onChange={(e) => setSessionData({...sessionData, revenueActivities: e.target.value})}
                        className="w-full p-3 border border-[var(--border-light)] rounded-lg focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--ink)] mb-1">What did the data tell you this week?</label>
                    <textarea placeholder="Real measurement of real execution. Not feelings, not impressions. Data."
                      value={sessionData.metricsNotes} onChange={(e) => setSessionData({...sessionData, metricsNotes: e.target.value})}
                      className="w-full p-3 border border-[var(--border-light)] rounded-lg h-32 focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                  </div>
                </div>
              )}

              {/* Phase 2: Challenge Analysis */}
              {currentPhase === 1 && (
                <div className="space-y-4" data-testid="challenge-analysis-content">
                  <div>
                    <label className="block text-sm font-medium text-[var(--ink)] mb-2">What obstacles prevented full execution? (Be honest)</label>
                    {sessionData.obstacles.map((obs, i) => (
                      <input key={i} type="text" placeholder={`Obstacle ${i + 1}`}
                        value={obs} onChange={(e) => updateObstacle(i, e.target.value)}
                        className="w-full p-3 border border-[var(--border-light)] rounded-lg mb-2 focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                    ))}
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--ink)] mb-1">Challenge Analysis Notes</label>
                    <textarea placeholder="Not excuses. Not 'I was busy.' The real obstacles, internal and external, that prevented full execution."
                      value={sessionData.challengeNotes} onChange={(e) => setSessionData({...sessionData, challengeNotes: e.target.value})}
                      className="w-full p-3 border border-[var(--border-light)] rounded-lg h-32 focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                  </div>
                </div>
              )}

              {/* Phase 3: Strategic Planning */}
              {currentPhase === 2 && (
                <div className="space-y-4" data-testid="strategic-planning-content">
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-[var(--status-success)] mb-1">Keep Doing</label>
                      <textarea placeholder="What's working?"
                        value={sessionData.keepDoing} onChange={(e) => setSessionData({...sessionData, keepDoing: e.target.value})}
                        className="w-full p-3 border border-[#E6F4EA] bg-[#0F9D58]/10 rounded-lg h-24 focus:ring-2 focus:ring-[var(--status-success)] focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[var(--status-error)] mb-1">Stop Doing</label>
                      <textarea placeholder="What's not working?"
                        value={sessionData.stopDoing} onChange={(e) => setSessionData({...sessionData, stopDoing: e.target.value})}
                        className="w-full p-3 border border-[#f28b82] bg-[#f28b82]/10 rounded-lg h-24 focus:ring-2 focus:ring-[#f28b82] focus:outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[var(--status-success)] mb-1">Start Doing</label>
                      <textarea placeholder="What new approach?"
                        value={sessionData.startDoing} onChange={(e) => setSessionData({...sessionData, startDoing: e.target.value})}
                        className="w-full p-3 border border-[var(--status-success)] bg-[#0F9D58]/10 rounded-lg h-24 focus:ring-2 focus:ring-[var(--status-success)] focus:outline-none" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--ink)] mb-1">Strategic Notes</label>
                    <textarea placeholder="Based on what you now know, what needs to change?"
                      value={sessionData.strategyNotes} onChange={(e) => setSessionData({...sessionData, strategyNotes: e.target.value})}
                      className="w-full p-3 border border-[var(--border-light)] rounded-lg h-24 focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                  </div>
                </div>
              )}

              {/* Phase 4: Next Week's Commitments */}
              {currentPhase === 3 && (
                <div className="space-y-4" data-testid="commitments-content">
                  <div className="bg-app-action/15 border border-app-action/30 rounded-xl p-4 mb-4">
                    <p className="text-app-action text-sm">
                      <strong>Remember:</strong> These are COMMITMENTS, not aspirations. Things you WILL do, documented and tracked.
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-[var(--ink)] mb-2">Next Week's Commitments</label>
                    {sessionData.nextWeekCommitments.map((comm, i) => (
                      <div key={i} className="flex items-center gap-2 mb-2">
                        <span className="w-6 h-6 rounded-full bg-app-action/15 text-app-action flex items-center justify-center text-sm font-medium">
                          {i + 1}
                        </span>
                        <input type="text" placeholder={`Commitment ${i + 1} - Be specific and measurable`}
                          value={comm} onChange={(e) => updateCommitment(i, e.target.value)}
                          className="flex-1 p-3 border border-[var(--border-light)] rounded-lg focus:ring-2 focus:ring-app-action focus:outline-none bg-[var(--section-tint)]" />
                      </div>
                    ))}
                  </div>
                  <button onClick={() => { setIsRunning(false); setSessionComplete(true); }} data-testid="complete-session-btn"
                    className="w-full bg-[var(--status-success)] hover:bg-[var(--status-success)] text-white py-3 rounded-xl font-medium mt-4">
                    Complete Session
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--border-light)] p-4 bg-[var(--section-tint)] flex items-center justify-between">
          <p className="text-sm text-[var(--text-secondary)]">
            Phase {currentPhase + 1} of {SESSION_PHASES.length} • {SESSION_PHASES[currentPhase].name}
          </p>
          {currentPhase < SESSION_PHASES.length - 1 && !sessionComplete && (
            <button onClick={() => startPhase(currentPhase + 1)} data-testid="next-phase-btn"
              className="text-app-action hover:text-app-action font-medium text-sm flex items-center gap-1">
              Next Phase
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          )}
        </div>
    </AccessibleDialog>
  );
};

export default WeeklyStrategicSession;
