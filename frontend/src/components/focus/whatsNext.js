export function normalizePriority(value) {
  const key = String(value || '').trim().toLowerCase();
  return ['high', 'peak'].includes(key) ? 'High' : key === 'low' ? 'Low' : 'Med';
}

const civilDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export function commitmentDate(commitment) {
  const value = commitment.deadline || commitment.deadlineDate || commitment.scheduled_date || commitment.scheduledDate || commitment.due;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return null;
  const raw = value.slice(0, 10);
  const [y, m, d] = raw.split('-').map(Number);
  const date = value.length === 10 ? new Date(y, m - 1, d) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (value.length === 10 && civilDay(date) !== raw) return null;
  return civilDay(date);
}
export const isOverdue = (commitment, now = new Date()) => {
  const day = commitmentDate(commitment);
  return !!day && day < civilDay(now) && !commitment.completed;
};
export function formatCommitmentDue(commitment) {
  const day = commitmentDate(commitment);
  if (!day) return typeof commitment.due === 'string' ? commitment.due : '';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
const dueRank = (item, now) => {
  const day = commitmentDate(item);
  const label = String(item.due || '').trim().toLowerCase();
  if (isOverdue(item, now)) return 0;
  if (day === civilDay(now) || label === 'today') return 1;
  return 2;
};
export function compareCommitments(a, b, now = new Date()) {
  const priorities = { High: 0, Med: 1, Low: 2 };
  const age = item => {
    const time = Date.parse(item.created_at || item.createdAt || '');
    return Number.isNaN(time) ? 0 : time;
  };
  return dueRank(a, now) - dueRank(b, now)
    || priorities[normalizePriority(a.priority)] - priorities[normalizePriority(b.priority)]
    || age(a) - age(b);
}
export const rankCommitments = (items, now = new Date()) =>
  items.filter(c => !c.completed && !['completed', 'archived'].includes(c.status))
    .slice().sort((a, b) => compareCommitments(a, b, now));

// Preserve imported Commitment identities; only standalone Google rows need the
// same timer shape used by the existing Google Task start action.
export function todayCandidates(commitments = [], googleTasks = []) {
  const rows = [...commitments];
  for (const task of googleTasks) {
    const googleId = task.googleTaskId || task.google_task_id || task.id;
    const listId = task.listId || task.googleListId || task.google_list_id;
    if (!googleId || rows.some(row => {
      const existingId = row.googleTaskId || row.google_task_id;
      const existingList = row.listId || row.googleListId || row.google_list_id;
      return (existingId && String(existingId) === String(googleId)
        && (!existingList || !listId || String(existingList) === String(listId)))
        || String(row.id) === `gtask_${googleId}`;
    })) continue;
    rows.push({
      ...task, id: `gtask_${googleId}`, googleTaskId: googleId, listId,
      isGoogleTask: true, description: task.description || task.notes || '',
      priority: normalizePriority(task.priority),
    });
  }
  return rows;
}

const candidates = ({ commitments = [], googleTasks = [], googleTasksConnected = false }) => [
  ...commitments,
  ...(googleTasksConnected ? googleTasks.filter(t => t.status !== 'completed').map(t => ({
    ...t, id: `gtask_${t.id}`, description: t.notes || '', googleTaskId: t.id,
    isGoogleTask: true, priority: normalizePriority(t.priority),
  })) : []),
];
export function getNextUpTasks(options) {
  const { activeTask, launchCommitmentId, limit = 3 } = options;
  const ranked = rankCommitments(candidates(options).filter(c =>
    c.id !== activeTask?.id && (!c.isGoogleTask || c.googleTaskId !== activeTask?.googleTaskId)));
  // Preserve an explicit choice made by the member, not a slot/category bias.
  const selected = ranked.find(c => String(c.id) === String(launchCommitmentId));
  return (selected ? [selected, ...ranked.filter(c => c !== selected)] : ranked).slice(0, limit);
}
export const getWhatsNextTask = options => getNextUpTasks({ ...options, limit: 1 })[0] || null;
