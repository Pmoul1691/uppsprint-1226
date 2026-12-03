const writes = new WeakMap();

// Read metadata after the previous write finishes. A Today selection must not
// overwrite a completion concurrently published by the Room.
export function publishRoomTask(participant, task, completedTitle) {
  if (!participant) return Promise.resolve();
  const previous = writes.get(participant) || Promise.resolve();
  const write = previous.catch(() => {}).then(async () => {
    let meta;
    try { meta = JSON.parse(participant.metadata || '{}'); } catch { meta = {}; }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) meta = {};
    const titles = Array.isArray(meta.commitments) ? meta.commitments : [];
    const completed = Array.isArray(meta.completed) ? meta.completed : [];
    await participant.setMetadata(JSON.stringify({
      ...meta,
      active_commitment_id: task?.id || null,
      commitments: task ? [task.title, ...titles.filter(title => title !== task.title && title !== completedTitle)].slice(0, 3) : [],
      completed: completedTitle ? [...new Set([...completed, completedTitle])] : completed,
    }));
  });
  writes.set(participant, write);
  const clear = () => { if (writes.get(participant) === write) writes.delete(participant); };
  write.then(clear, clear);
  return write;
}
