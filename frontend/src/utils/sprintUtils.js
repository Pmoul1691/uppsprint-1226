import { getCurrentSprintInSchedule } from './constants';

// Day-start aware. Returns the current sprint (or the 15-min recovery window
// after it, flagged isRecovery), shifted to the user's personal day-start.
export const getCurrentSprint = () => getCurrentSprintInSchedule({ includeRecovery: true });

export const getCognitiveRecommendation = (currentSprint, commitments) => {
  if (!currentSprint) return null;
  
  const uncompletedTasks = commitments.filter(c => !c.completed);
  
  // During recovery, suggest recovery activities
  if (currentSprint.isRecovery) {
    return {
      type: "recovery",
      message: "Recovery Period - Step away from work",
      suggestions: [
        "Take a walk outside (best option)",
        "Light stretching",
        "Look out the window",
        "Brief non-work conversation"
      ]
    };
  }
  
  // Find tasks matching current sprint's cognitive level
  const matchingTasks = uncompletedTasks.filter(t => {
    if (currentSprint.cognitiveLevel === "peak") return t.cognitiveLoad === "peak" || t.cognitiveLoad === "high";
    if (currentSprint.cognitiveLevel === "high") return t.cognitiveLoad === "high" || t.cognitiveLoad === "moderate";
    if (currentSprint.cognitiveLevel === "moderate") return t.cognitiveLoad === "moderate" || t.cognitiveLoad === "low";
    return t.cognitiveLoad === "low";
  });
  
  // Prioritize by due date and priority
  const prioritized = matchingTasks.sort((a, b) => {
    const priorityOrder = { High: 0, Med: 1, Low: 2 };
    const dueOrder = { Today: 0, "This Week": 1, "Next Week": 2 };
    return (priorityOrder[a.priority] - priorityOrder[b.priority]) || (dueOrder[a.due] - dueOrder[b.due]);
  });
  
  return {
    type: "task",
    sprint: currentSprint,
    recommendedTasks: prioritized.slice(0, 3),
    message: `Sprint ${currentSprint.id}: ${currentSprint.name}`
  };
};
