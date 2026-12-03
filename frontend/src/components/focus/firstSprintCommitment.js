import { readApiError } from '@/lib/planAccess';
import { completionFetch } from './sprintCompletion';

// Read the authoritative open list rather than relying on a delayed app fetch.
// The operation key travels with the intent and survives failed/lost responses.
export async function resolveFirstSprintCommitment(task, { apiUrl, token, duration }) {
  if (task.id || !task.saveCommitment) return task;
  if (!token) throw new Error('Sign in again to save your Commitment.');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const listResponse = await completionFetch(`${apiUrl}/api/commitments`, { headers });
  if (!listResponse.ok) throw await readApiError(listResponse, 'Could not check your saved Commitments.');
  const list = await listResponse.json();
  if (!Array.isArray(list)) throw new Error('Could not check your saved Commitments.');
  const match = list.find(c => c.id && !c.completed && c.status !== 'completed'
    && (c.title || '').trim() === task.title.trim());
  let saved = match;
  if (!saved) {
    const response = await completionFetch(`${apiUrl}/api/commitments`, {
      method: 'POST', headers,
      body: JSON.stringify({
        title: task.title.trim(), priority: 'high', category: 'admin',
        sprint_slot: task.sprintSlot || 1, estimated_minutes: duration,
        idempotency_key: task.commitmentKey,
      }),
    });
    if (!response.ok) throw await readApiError(response, 'Could not save your Commitment.');
    saved = await response.json();
  }
  if (!saved?.id) throw new Error('Could not confirm your Commitment was saved.');
  return {
    ...task, ...saved, saveCommitment: false,
    sprintSlot: saved.sprintSlot ?? saved.sprint_slot ?? task.sprintSlot,
    estimatedMins: saved.estimatedMins ?? saved.estimated_minutes ?? duration,
  };
}