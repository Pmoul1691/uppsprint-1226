import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { DndContext, DragOverlay, closestCenter } from '@dnd-kit/core';
import { DailyProgressBadge } from '../ui/progress-indicator';
import { DraggableCommitment, DroppableSprintGroup } from './DndPrimitives';
import { groupCommitmentsBySprint } from './sprintConstants';
import { useSprintSchedule, useSprintsPerDay } from '../../hooks/useSprintSchedule';
import FirstStep from '../ui/FirstStep';
import { projectDotColor } from '../../utils/projectColors';

/* Today's Commitments list (Google Tasks + drag-and-drop sprint groups),
 * extracted verbatim from FocusPage (Phase 3 decomposition). Pure presentational;
 * all state/handlers passed in as props so behavior is identical. */
const CommitmentsList = ({
  activeTask, textPrimary, textSecondary, cardBg, borderColor, isDarkMode,
  todayCommitments, pendingGoogleTasks, dailySprintCount, googleTasksConnected,
  startTask, setCommitments, autoAssignSprint, API_URL,
  dndSensors, draggingCommitment, setDraggingCommitment, handleSprintDragEnd, currentSprint,
  setActiveTab, projects = [], onProjectChange,
}) => {
  // Tracks which commitment card currently has the inline project picker open.
  const [pickerOpenId, setPickerOpenId] = useState(null);
  const hasProjects = projects.length > 0;
  // Subscribe so per-sprint group clock times re-render live when the user
  // changes their personal day-start (groupCommitmentsBySprint reads it).
  useSprintSchedule();
  // The user's chosen day-shape (how many sprints they planned today) is the
  // real denominator for the progress badge, not a hardcoded 6.
  const plannedSprintCount = useSprintsPerDay();
  return (
    <>
        {!activeTask && (
          <div className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 min-w-0 w-full">
                <h3 className={`text-base sm:text-lg font-semibold ${textPrimary}`}>
                  Today's Commitments
                  {(todayCommitments.length + pendingGoogleTasks.length) > 0 && (
                    <span className={`ml-1 sm:ml-2 text-xs sm:text-sm font-normal ${textSecondary}`}>
                      ({todayCommitments.length + pendingGoogleTasks.length} remaining)
                    </span>
                  )}
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab && setActiveTab('Commitments')}
                  data-testid="manage-commitments-btn"
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                    isDarkMode
                      ? 'border-[#3c4043] text-neutral-300 hover:bg-[#3c4043]'
                      : 'border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                  }`}
                >
                  Manage commitments
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </button>
                {/* Daily Sprint Progress Badge */}
                {/* Reflect the user's selected day-shape (e.g. 0/2 on a
                    2-sprint day), never a hardcoded 6. */}
                <DailyProgressBadge 
                  completed={dailySprintCount} 
                  total={plannedSprintCount} 
                  isDarkMode={isDarkMode} 
                />
              </div>
            </div>

            {/* Google Tasks Section */}
            {googleTasksConnected && pendingGoogleTasks.length > 0 && (
              <div className="mb-4" data-testid="task-list">
                <div className="flex items-center gap-2 mb-3">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#0F9D58"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#F9AB00"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                  <span className={`text-sm font-medium ${textSecondary}`}>Google Tasks ({pendingGoogleTasks.length})</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {pendingGoogleTasks.map((task, idx) => (
                    <motion.div
                      key={task.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className={`${cardBg} rounded-2xl p-4 border border-[var(--border-light)] border-l-2 border-l-[var(--text-secondary)] cursor-pointer hover:border-app-action hover:border-l-app-action shadow-[var(--shadow-sm)] transition-colors`}
                      onClick={() => startTask({
                        id: `gtask_${task.id}`,
                        title: task.title,
                        description: task.notes || '',
                        priority: 'high',
                        due: task.due,
                        isGoogleTask: true,
                        googleTaskId: task.id,
                        listId: task.listId,
                        estimatedMins: 45,
                        sprintSlot: task.sprintSlot || null,
                        hasSprint: task.hasSprint
                      })}
                      data-testid={`gtask-${task.id}`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-[var(--app-action-dim)] text-app-action">
                              GOOGLE
                            </span>
                            {task.hasSprint && (
                              <span className={`text-xs px-2 py-0.5 rounded font-medium ${isDarkMode ? 'bg-app-action/20 text-app-action' : 'bg-[var(--app-action-dim)] text-app-action'}`}>
                                S{task.sprintSlot}
                              </span>
                            )}
                            {task.due && (
                              <span className={`text-xs ${new Date(task.due) < new Date() ? 'text-[var(--status-error)]' : textSecondary}`}>
                                Due {new Date(task.due).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          <h4 className={`font-medium ${textPrimary}`}>{task.title}</h4>
                          {task.notes && (
                            <p className={`text-sm mt-1 ${textSecondary} line-clamp-1`}>{task.notes}</p>
                          )}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            startTask({
                              id: `gtask_${task.id}`,
                              title: task.title,
                              description: task.notes || '',
                              priority: 'high',
                              due: task.due,
                              isGoogleTask: true,
                              googleTaskId: task.id,
                              listId: task.listId,
                              estimatedMins: 45,
                              sprintSlot: task.sprintSlot || null,
                              hasSprint: task.hasSprint
                            });
                          }}
                          className="text-app-action hover:text-app-action p-2"
                          title="Start a Sprint on this Commitment"
                          aria-label="Start a Sprint on this Commitment"
                        >
                          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

            {/* Local Commitments */}
            {todayCommitments.length > 0 && (
              <div className="mb-4">
                {googleTasksConnected && pendingGoogleTasks.length > 0 && (
                  <div className="flex items-center gap-2 mb-3">
                    <svg className={`w-4 h-4 ${textSecondary}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                    <span className={`text-sm font-medium ${textSecondary}`}>Local Commitments ({todayCommitments.length})</span>
                  </div>
                )}
                <div className="space-y-6">
                  <DndContext
                    sensors={dndSensors}
                    collisionDetection={closestCenter}
                    onDragStart={(e) => setDraggingCommitment(e?.active?.data?.current?.commitment || null)}
                    onDragCancel={() => setDraggingCommitment(null)}
                    onDragEnd={handleSprintDragEnd}
                  >
                  {groupCommitmentsBySprint(todayCommitments).map((group) => {
                    const isCurrentSprint = currentSprint?.id === group.id;
                    return (
                    <DroppableSprintGroup key={group.id} groupId={group.id}>
                    <div data-testid={`sprint-group-${group.id}`}>
                      {/* Sprint group header pill, section-tint background so the
                          group has visual identity even when its cards are empty. */}
                      <div className={`mb-3 px-3 py-2 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}>
                        <div className="flex items-baseline justify-between">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] tracking-[0.2em] font-semibold ${isCurrentSprint ? "text-[var(--status-error)]" : "text-app-action"}`}>
                              {group.id === "unassigned" ? "UNSCHEDULED" : `SPRINT ${group.id}`}
                            </span>
                            <span className={`text-sm font-semibold ${textPrimary}`}>
                              {group.name}
                            </span>
                            {group.start && (
                              <span className={`text-xs ${textSecondary} tabular-nums`}>
                                {group.start} · {group.end}
                              </span>
                            )}
                          </div>
                          <span className={`text-xs ${textSecondary}`}>{group.items.length} commitment{group.items.length === 1 ? "" : "s"}</span>
                        </div>
                        {group.coaching && (
                          <p className={`text-[11px] italic mt-0.5 ${textSecondary}`}>{group.coaching}</p>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {group.items.map((commitment, idx) => {
                          // Left-accent color: red for current sprint, light border otherwise
                          const accentClass = isCurrentSprint
                            ? 'border-l-[var(--status-error)]'
                            : 'border-l-[var(--border-light)]';
                          // Priority badge uses semantic action tokens.
                          const priorityBadge =
                            commitment.priority === 'peak' || commitment.priority === 'High'
                              ? 'bg-status-error/10 text-[var(--status-error)]'
                              : commitment.priority === 'high'
                                ? 'bg-status-warning/15 text-[var(--status-warning)]'
                                : 'bg-[var(--section-tint)] text-[var(--text-secondary)]';
                          // Project affordance for this card.
                          const assignedProject = hasProjects
                            ? projects.find((p) => p.project_id === commitment.project_id)
                            : null;
                          const isPickerOpen = pickerOpenId === commitment.id;
                          const togglePicker = (e) => {
                            e.stopPropagation();
                            setPickerOpenId((prev) =>
                              prev === commitment.id ? null : commitment.id
                            );
                          };
                          const pickProject = (projectId) => {
                            setPickerOpenId(null);
                            if (onProjectChange) onProjectChange(commitment.id, projectId);
                          };
                          return (
                          <DraggableCommitment key={commitment.id} commitment={commitment}>
                          <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.04 }}
                            className={`${cardBg} rounded-2xl p-4 border border-[var(--border-light)] border-l-2 ${accentClass} shadow-[var(--shadow-sm)] hover:shadow-[var(--shadow-md)] transition-shadow`}
                            onClick={() => startTask(commitment)}
                            data-testid={`commitment-${commitment.id}`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${priorityBadge}`}>
                                    {commitment.priority?.toUpperCase() || 'MEDIUM'}
                                  </span>
                                  {commitment.recurrence && commitment.recurrence !== 'none' && (
                                    <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-[var(--app-action-dim)] text-app-action flex items-center gap-1" title={`Repeats ${commitment.recurrence}`}>
                                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                      </svg>
                                      {commitment.recurrence === 'daily' ? 'Daily' : commitment.recurrence === 'weekly' ? 'Weekly' : 'Monthly'}
                                    </span>
                                  )}
                                  {/* Project badge, shown inline with other chips */}
                                  {hasProjects && (
                                    assignedProject ? (
                                      <button
                                        type="button"
                                        onTouchStart={(e) => e.stopPropagation()}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={togglePicker}
                                        data-testid={`project-badge-${commitment.id}`}
                                        className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap ${
                                          isPickerOpen
                                            ? 'border-app-action bg-app-action/10 text-app-action'
                                            : (isDarkMode ? 'border-[#3c4043] bg-[#292a2d] text-neutral-300 hover:border-app-action/60' : 'border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action/40')
                                        }`}
                                      >
                                        <span
                                          className="w-2 h-2 rounded-full shrink-0"
                                          style={{ backgroundColor: projectDotColor(assignedProject.color) }}
                                        />
                                        {assignedProject.name}
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onTouchStart={(e) => e.stopPropagation()}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={togglePicker}
                                        data-testid={`project-add-${commitment.id}`}
                                        className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs border border-dashed transition-colors whitespace-nowrap ${
                                          isPickerOpen
                                            ? 'border-app-action text-app-action'
                                            : (isDarkMode ? 'border-[#3c4043] text-[#5f6368] hover:border-app-action/40 hover:text-neutral-400' : 'border-[var(--border-light)] text-[var(--text-light)] hover:border-app-action/40 hover:text-[var(--text-secondary)]')
                                        }`}
                                      >
                                        + Project
                                      </button>
                                    )
                                  )}
                                </div>
                                <h4 className={`font-medium ${textPrimary}`}>{commitment.title}</h4>
                                {commitment.description && (
                                  <p className={`text-sm mt-1 ${textSecondary}`}>{commitment.description}</p>
                                )}
                                {/* Inline project picker, expand below the text, stop card click */}
                                {hasProjects && isPickerOpen && (
                                  <div
                                    data-testid={`project-picker-${commitment.id}`}
                                    className={`mt-3 pt-3 border-t flex flex-wrap gap-2 ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}
                                    onTouchStart={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                    onPointerDown={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => pickProject(null)}
                                      className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                        !commitment.project_id
                                          ? 'border-app-action bg-app-action/10 text-app-action'
                                          : (isDarkMode ? 'border-[#3c4043] text-neutral-400 hover:border-app-action/40' : 'border-[var(--border-light)] text-[var(--text-secondary)] hover:border-app-action/30')
                                      }`}
                                    >
                                      No project
                                    </button>
                                    {projects.map((p) => (
                                      <button
                                        key={p.project_id}
                                        type="button"
                                        onClick={() => pickProject(p.project_id)}
                                        data-testid={`project-pick-${commitment.id}-${p.project_id}`}
                                        className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                          commitment.project_id === p.project_id
                                            ? 'border-app-action bg-app-action/10 text-app-action'
                                            : (isDarkMode ? 'border-[#3c4043] text-neutral-300 hover:border-app-action/40' : 'border-[var(--border-light)] text-[var(--ink)] hover:border-app-action/30')
                                        }`}
                                      >
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: projectDotColor(p.color) }} />
                                        {p.name}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <button
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startTask(commitment);
                                }}
                                className="text-app-action hover:text-app-action p-2 shrink-0"
                                data-testid={`start-${commitment.id}`}
                                title="Start a Sprint on this Commitment"
                                aria-label="Start a Sprint on this Commitment"
                              >
                                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                              </button>
                            </div>
                          </motion.div>
                          </DraggableCommitment>
                        );
                        })}
                      </div>
                    </div>
                    </DroppableSprintGroup>
                  );
                  })}
                  <DragOverlay>
                    {draggingCommitment ? (
                      <div
                        className={`${cardBg} rounded-2xl p-4 border border-[var(--border-light)] shadow-2xl rotate-2`}
                        data-testid={`drag-overlay-${draggingCommitment.id}`}
                      >
                        <h4 className={`font-medium ${textPrimary}`}>{draggingCommitment.title}</h4>
                      </div>
                    ) : null}
                  </DragOverlay>
                  </DndContext>
                </div>
              </div>
            )}
            
            {/* Empty State */}
            {todayCommitments.length === 0 && pendingGoogleTasks.length === 0 && (
              <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] py-12 px-8 text-center shadow-[var(--shadow-sm)]">
                {/* Checkmark circle icon */}
                <svg
                  className="w-10 h-10 mx-auto mb-4 text-app-action"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className={`font-semibold text-base ${textPrimary} mb-1`}>Your day is clear.</p>
                <p className={`text-sm ${textSecondary} mb-5`}>Add a commitment above to plan your first sprint.</p>
                <div className="max-w-sm mx-auto">
                  <FirstStep>Name today&rsquo;s one thing.</FirstStep>
                </div>
              </div>
            )}
          </div>
        )}

    </>
  );
};

export default CommitmentsList;
