import { getNextUpTasks, getWhatsNextTask } from '../whatsNext';

describe('getWhatsNextTask Home launch handoff', () => {
  const launchCommitment = {
    id: 'home-choice',
    title: 'Call the most important client',
    priority: 'low',
    completed: false,
  };
  const competingCommitment = {
    id: 'local-priority',
    title: 'Higher-priority local commitment',
    priority: 'high',
    completed: false,
  };
  const googleTask = {
    id: 'google-choice',
    title: 'Imported Google Task',
    notes: 'A competing imported task',
    status: 'needsAction',
  };

  it('keeps Home’s selected open commitment ahead of Google Tasks', () => {
    const next = getWhatsNextTask({
      commitments: [competingCommitment, launchCommitment],
      googleTasks: [googleTask],
      googleTasksConnected: true,
      launchCommitmentId: launchCommitment.id,
    });

    expect(next).toBe(launchCommitment);
  });

  it('returns to the shared priority ranking once the selected commitment is completed', () => {
    const next = getWhatsNextTask({
      commitments: [
        { ...competingCommitment },
        { ...launchCommitment, completed: true },
      ],
      googleTasks: [googleTask],
      googleTasksConnected: true,
      launchCommitmentId: launchCommitment.id,
    });

    expect(next).toEqual(expect.objectContaining({
      id: 'local-priority',
    }));
  });
});


describe('getNextUpTasks Home launch handoff', () => {
  it('keeps the selected open commitment first in the live preview', () => {
    const next = getNextUpTasks({
      commitments: [
        { id: 'local-priority', title: 'Higher-priority local commitment', priority: 'high' },
        { id: 'home-choice', title: 'Call the most important client', priority: 'low' },
      ],
      googleTasks: [{ id: 'google-choice', title: 'Imported Google Task' }],
      googleTasksConnected: true,
      launchCommitmentId: 'home-choice',
    });

    expect(next.map(task => task.id)).toEqual([
      'home-choice',
      'local-priority',
      'gtask_google-choice',
    ]);
  });

  it('returns to normal Google/local ordering after the selected commitment is completed', () => {
    const next = getNextUpTasks({
      commitments: [
        { id: 'local-priority', title: 'Higher-priority local commitment', priority: 'high' },
        { id: 'home-choice', title: 'Call the most important client', priority: 'low', completed: true },
      ],
      googleTasks: [{ id: 'google-choice', title: 'Imported Google Task' }],
      googleTasksConnected: true,
      launchCommitmentId: 'home-choice',
    });

    expect(next.map(task => task.id)).toEqual([
      'local-priority',
      'gtask_google-choice',
    ]);
  });
});