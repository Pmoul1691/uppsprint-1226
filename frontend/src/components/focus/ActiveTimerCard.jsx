import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTimerTick } from '../../context/TimerContext';
import UltradianDial from '../UltradianDial';
import { getNextUpTasks } from './whatsNext';

/* Active sprint timer takeover, extracted verbatim from FocusPage (Phase 3
 * decomposition). Pure presentational; timer state + handlers are passed in as
 * props so behavior is identical to the previous inline block. */
const ActiveTimerCard = ({
  activeTask, timerPhase, isTimerRunning,
  selectedDuration = 75, selectedBreak = 15,
  stopTask, pauseTimer, resumeTimer, skipTask, completeAndContinue, skipBreak,
  finishSprint, isSavingSprint = false, sprintCompletionError = null, retrySprintCompletion,
  resultPromptVisible = false,
  sprintSaveConfirmed = false,
  isDarkMode,
  googleTasks, googleTasksConnected, commitments, sessionCommitments = [],
  launchCommitmentId = null,
  borderColor, textSecondary, textPrimary,
  onCreateOrJoinRoom,
  addRoomToSprint, addingRoomToSprint = false, canAddRoomToSprint = false,
}) => {
  // Subscribe to the per-second tick HERE (leaf) so FocusPage no longer
  // re-renders its whole subtree every second.
  const { timeRemaining } = useTimerTick();
  // Phase-aware accents around the shared <UltradianDial>. Red for execution
  // (heads-down sprint), green for recovery, matching the landing FocusShowcase
  // and /method so the timer looks identical everywhere.
  const isBreak = timerPhase === 'recovery';
  const completionPending = isSavingSprint || !!sprintCompletionError;
  const hasCommitment = !!activeTask?.id;
  const accentText = isBreak ? 'text-[var(--status-success)]' : 'text-[var(--status-error)]';
  return (
        <AnimatePresence>
          {activeTask && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className={`active-sprint-workspace relative overflow-hidden rounded-[24px] border py-6 sm:py-10 px-6 sm:px-10 mb-5 bg-[var(--surface)] transition-colors duration-[600ms] ${
                timerPhase === 'recovery'
                  ? 'border-status-success/30'
                  : 'border-[var(--border-light)]'
              }`}
              data-testid="active-task-timer"
            >
              <div className="relative">
                {/* Top row, eyebrow + End */}
                <div className="flex items-center justify-between mb-5">
                  <p className={`font-sans text-xs font-semibold tracking-[0.12em] uppercase ${accentText}`}>
                    {timerPhase === 'recovery' ? 'Recovery' : 'Focused work'}
                  </p>
                  {!isTimerRunning && <span className="text-sm text-[var(--text-secondary)]">Paused</span>}
                </div>

                {/* Task title, heading font, large */}
                <h2
                  className="text-center font-semibold text-[var(--ink)] leading-tight mb-6"
                  style={{ fontFamily: "var(--font-heading)", fontSize: "clamp(1.5rem, 3vw, 2.25rem)", letterSpacing: "-0.03em" }}
                >
                  {timerPhase === 'recovery' ? 'Take a break.' : activeTask.title}
                </h2>

                {/* The shared circular ultradian dial, one ring split into a red
                    execution arc and a green recovery arc, driven by the live
                    timer. Identical to the landing FocusShowcase / MethodPage. */}
                <div className="flex flex-col items-center justify-center mb-6">
                  <UltradianDial
                    remaining={timeRemaining}
                    phase={isBreak ? 'recovery' : 'execution'}
                    executeMin={Number(selectedDuration) || 75}
                    recoverMin={Number(selectedBreak) || 15}
                    dialClassName="w-52 h-52 sm:w-72 sm:h-72"
                    helper={isBreak
                      ? 'Step away from the screen. Stretch or get some water.'
                      : 'One Commitment. Give it your attention.'}
                  />
                </div>

                 {/* Each finish choice explains what it records. */}
                 <div className={`mx-auto grid max-w-lg gap-4 ${timerPhase === 'execution' && hasCommitment ? 'sm:grid-cols-2' : ''}`}>
                   <div className="text-center">
                  <button
                    onClick={sprintCompletionError ? retrySprintCompletion : finishSprint}
                    disabled={isSavingSprint}
                    aria-busy={isSavingSprint}
                     aria-describedby="finish-sprint-description"
                    data-testid="finish-sprint-btn"
                    className={`inline-flex w-full justify-center items-center rounded-full px-5 py-3 font-sans text-sm font-medium disabled:opacity-60 ${resultPromptVisible ? 'border border-[var(--border-light)] text-[var(--ink)]' : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'}`}
                  >
                     {isSavingSprint ? (sprintSaveConfirmed ? 'Saving Commitment…' : 'Saving Sprint…') : sprintCompletionError ? (sprintSaveConfirmed ? 'Retry Commitment done' : 'Retry saving') : 'Finish Sprint'}
                  </button>
                   <p id="finish-sprint-description" className="mt-2 text-sm text-[var(--text-light)]">
                     {sprintSaveConfirmed ? 'Your focused time is saved. Retry marking this Commitment complete.' : hasCommitment ? 'Save your focused time. Leave this Commitment open.' : 'Save your focused time.'}
                   </p>
                   </div>
                   {timerPhase === 'execution' && hasCommitment && (
                     <div className="text-center">
                       <button
                         onClick={completeAndContinue}
                         disabled={completionPending}
                         aria-describedby="commitment-done-description"
                         className="inline-flex w-full justify-center items-center rounded-full border border-[var(--border-light)] text-[var(--ink)] px-5 py-3 font-sans text-sm font-medium hover:bg-[var(--section-tint)] disabled:opacity-60"
                         data-testid="whats-next-btn"
                       >
                         Commitment done
                       </button>
                       <p id="commitment-done-description" className="mt-2 text-sm text-[var(--text-light)]">
                         Save your focused time and mark this action complete.
                       </p>
                     </div>
                   )}
                 </div>
                 {completionPending && (
                   <p role={sprintCompletionError ? 'alert' : 'status'} className={`mt-4 text-center text-sm ${sprintCompletionError ? 'text-[var(--status-error)]' : 'text-[var(--text-light)]'}`}>
                     {sprintCompletionError || 'Your timer is paused while we save. Keep this page open.'}
                   </p>
                 )}

                 {/* Timer adjustments are secondary to the two finish choices. */}
                 <div className="mt-5 flex justify-center gap-2 flex-wrap">
                  {isTimerRunning ? (
                    <button
                      onClick={pauseTimer}
                      disabled={completionPending}
                      className="inline-flex items-center text-app-action hover:text-[var(--ink)] px-5 py-2.5 rounded-full transition-colors font-sans font-medium text-sm"
                      data-testid="pause-timer"
                    >
                      Pause
                    </button>
                  ) : (
                    <button
                      onClick={resumeTimer}
                      disabled={completionPending || timeRemaining <= 0}
                      className="inline-flex items-center rounded-full bg-[var(--ink)] text-[var(--surface)] px-7 py-3 font-sans text-sm font-semibold tracking-wide hover:bg-[var(--ink)] transition-colors"
                      data-testid="resume-timer"
                    >
                      Resume
                    </button>
                  )}
                  <details className="mt-2 basis-full text-center" data-testid="active-sprint-options">
                    <summary className="mx-auto w-fit cursor-pointer rounded px-3 py-2 text-sm font-medium text-[var(--text-secondary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action">Sprint options</summary>
                    <div className="mt-2 flex flex-wrap justify-center gap-2">
                  {timerPhase === 'execution' && (
                    <>
                      <button
                        onClick={skipTask}
                        disabled={completionPending}
                        className="inline-flex items-center gap-1.5 text-app-action hover:text-[var(--ink)] px-5 py-2.5 rounded-full transition-colors font-sans font-medium text-sm"
                        data-testid="skip-task-btn"
                        title="Leave this Commitment open and switch to the next"
                      >
                        Switch Commitment
                      </button>
                    </>
                  )}
                      <button
                        onClick={stopTask}
                        disabled={completionPending}
                         title="Discard this timer without saving focused time. Your Commitment stays open."
                        className="rounded-full px-5 py-2.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--status-error)] disabled:opacity-50"
                        data-testid="stop-task"
                      >
                        Discard Sprint
                      </button>
                    </div>
                    <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]" data-testid="timer-visibility-note">
                      Your timer keeps counting when you leave UpSprint. Quiet chimes mark recovery and the end of your Sprint. Locked devices may silence them.
                    </p>
                  </details>
                  {timerPhase === 'recovery' && (
                    <button
                      onClick={skipBreak}
                      disabled={completionPending}
                      className="inline-flex items-center gap-2 rounded-full border border-[var(--border-light)] px-5 py-2.5 font-sans text-sm font-medium text-[var(--ink)] transition-colors"
                      data-testid="skip-break-btn"
                    >
                      Skip break
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                      </svg>
                    </button>
                  )}
                </div>

                {/* Add a room to THIS running solo sprint (unified model,
                    Sprint owns Room). Subtle action link; only shown once the
                    unified sprint id is known and we're heads-down (execution). */}
                {timerPhase === 'execution' && canAddRoomToSprint && addRoomToSprint && (
                  <div className="mt-4 flex justify-center">
                    <button
                      onClick={addRoomToSprint}
                      disabled={addingRoomToSprint || completionPending}
                      data-testid="add-room-to-sprint-btn"
                      className="font-sans text-sm font-medium text-app-action hover:text-app-action-hover underline underline-offset-4 decoration-app-action/40 hover:decoration-app-action transition-colors disabled:opacity-50 disabled:cursor-default"
                    >
                      {addingRoomToSprint ? 'Opening room…' : 'Add a room to this sprint'}
                    </button>
                  </div>
                )}

                {/* Create or Join a Room. Routes to the unified Sprint Rooms
                    hub while the sprint keeps running in the global timer.
                    Mirrors the idle Focus action so it reads the same everywhere. */}
                {onCreateOrJoinRoom && (
                  <details className="mt-4 text-center" data-testid="active-room-options">
                    <summary className="mx-auto w-fit cursor-pointer rounded px-3 py-2 text-sm font-medium text-[var(--text-secondary)]">Room options</summary>
                    <button
                      onClick={onCreateOrJoinRoom}
                      data-testid="active-timer-create-or-join-room-btn"
                      className="mt-2 inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] px-4 py-2.5 font-sans font-semibold text-sm hover:border-[var(--ink)] transition-colors"
                    >
                      <svg className="w-5 h-5 text-[var(--status-success)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a4 4 0 10-3-6.65" />
                      </svg>
                      Add or join a Room
                    </button>
                  </details>
                )}
              </div>

              {/* This sprint's commitments, what the user said they'd execute on */}
              {timerPhase === 'execution' && sessionCommitments.filter(Boolean).length > 0 && (
                <details className={`mt-6 pt-4 border-t ${borderColor}`} data-testid="sprint-commitments-live">
                  <summary className={`cursor-pointer text-sm font-medium mb-3 ${textSecondary}`}>This Sprint’s Commitments</summary>
                  <ul className="space-y-2">
                    {sessionCommitments.filter(Boolean).slice(0, 3).map((c, i) => (
                      <li key={i} className="flex items-start gap-2.5" data-testid={`sprint-commitment-live-${i + 1}`}>
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-app-action text-[var(--app-on-action)] text-[10px] font-bold tabular-nums">
                          {i + 1}
                        </span>
                        <span className={`text-sm leading-snug ${textPrimary}`}>{c}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {/* Next Up Indicator - Shows next 3 tasks */}
              {timerPhase === 'execution' && (() => {
                const nextTasks = getNextUpTasks({
                  commitments,
                  googleTasks,
                  googleTasksConnected,
                  activeTask,
                  launchCommitmentId,
                });
                
                if (nextTasks.length > 0) {
                  return (
                    <details className={`mt-6 pt-4 border-t ${borderColor}`} data-testid="active-sprint-next-up">
                      <summary className={`cursor-pointer text-sm font-medium mb-3 ${textSecondary}`}>After this Sprint</summary>
                      <div className="space-y-2">
                        {nextTasks.map((task, index) => (
                          <div key={task.id} className={`flex items-center gap-2 ${index === 0 ? '' : 'opacity-60'}`}>
                            <span className={`w-5 h-5 flex items-center justify-center rounded-full text-xs font-medium ${
                              index === 0 
                                ? 'bg-app-action text-[var(--app-on-action)]'
                                : (isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'border border-[var(--border-light)] text-[var(--text-secondary)]')
                            }`}>
                              {index + 1}
                            </span>
                            {task.isGoogleTask ? (
                              <svg role="img" aria-label="Google" className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none">
                                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#0F9D58"/>
                                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#F9AB00"/>
                                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                              </svg>
                            ) : (
                              <svg className={`w-4 h-4 flex-shrink-0 ${textSecondary}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                              </svg>
                            )}
                            <span className={`text-sm ${textPrimary} truncate flex-1`}>{task.title}</span>
                            {task.isGoogleTask && task.due && (
                              <span className={`text-xs ${textSecondary}`}>
                                {new Date(task.due).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </details>
                  );
                }
                return null;
              })()}
            </motion.div>
          )}
        </AnimatePresence>

  );
};

export default ActiveTimerCard;
