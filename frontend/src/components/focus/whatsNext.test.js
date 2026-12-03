import { rankCommitments, getWhatsNextTask, getNextUpTasks, normalizePriority, formatCommitmentDue, isOverdue, todayCandidates } from './whatsNext';
import { orderOpenCommitments } from './TodayCommitments';
const now = new Date(2026, 9, 27, 12);
test('due buckets beat priority and priority beats age inside a bucket', () => {
  const rows = [
    { id: 'future', due: '2026-10-29', priority: 'peak' },
    { id: 'week', due: 'This Week' },
    { id: 'today', due: 'Today', priority: 'low' },
    { id: 'old', due: '2026-10-20', priority: 'Low' },
    { id: 'high-old', due: '2026-10-21', priority: 'High' },
    { id: 'high-older', due: '2026-10-22', priority: 'high', created_at: '2026-01-01' },
  ];
  expect(rankCommitments(rows, now).map(c => c.id)).toEqual(['high-old', 'high-older', 'old', 'today', 'future', 'week']);
});
test('shared Today ordering keeps overdue before today and accepts scheduled dates', () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const rows = [
    { id: 'today', scheduled_date: dateKey(new Date()), priority: 'high' },
    { id: 'overdue', scheduled_date: dateKey(yesterday), priority: 'low' },
    { id: 'later-new', priority: 'high', created_at: '2026-02-01' },
    { id: 'later-old', priority: 'high', created_at: '2026-01-01' },
    { id: 'low', priority: 'low', created_at: '2025-01-01' },
  ];
  expect(orderOpenCommitments(rows).map(row => row.id))
    .toEqual(['overdue', 'today', 'later-old', 'later-new', 'low']);
});
test('Google candidates preserve imported Commitments and deduplicate their Google rows', () => {
  const imported = { id: 'commitment-1', google_task_id: 'g1', title: 'Imported' };
  expect(todayCandidates([imported], [{ id: 'g1', title: 'Remote copy' }, { id: 'g2', title: 'Standalone' }]))
    .toEqual([imported, expect.objectContaining({ id: 'gtask_g2', title: 'Standalone', isGoogleTask: true })]);
});
test('both next selectors share the same ranking', () => {
  const options = { commitments: [{ id: 'a', due: 'Today', priority: 'Low' }, { id: 'b', due: 'This Week', priority: 'High' }] };
  expect(getWhatsNextTask(options)).toEqual(getNextUpTasks(options)[0]);
});
test('semantic due labels are never parsed as dates', () => {
  expect(formatCommitmentDue({ due: 'Today' })).toBe('Today');
  expect(formatCommitmentDue({ due: 'This Week' })).toBe('This Week');
  expect(formatCommitmentDue({ due: '2026-02-31' })).not.toContain('Invalid Date');
  expect(isOverdue({ due: '2026-10-26' }, now)).toBe(true);
  expect(['high', 'peak', 'High'].map(normalizePriority)).toEqual(['High', 'High', 'High']);
});
