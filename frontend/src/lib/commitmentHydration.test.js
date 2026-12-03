import { resolveCommitmentHydration } from './commitmentHydration';

test('an unchanged startup list is authoritative, including an empty list', async () => {
  const reload = jest.fn();
  const result = await resolveCommitmentHydration({
    data: [], revision: 0, getRevision: () => 0, reload,
  });
  expect(result.data).toEqual([]);
  expect(result.isCurrent()).toBe(true);
  expect(reload).not.toHaveBeenCalled();
});

test.each([
  ['created', [{ id: 'new', title: 'Saved action' }]],
  ['completed', [{ id: 'existing', completed: true }]],
  ['deleted', []],
])('a %s Commitment causes a fresh read instead of a stale replacement', async (_, latest) => {
  const reload = jest.fn().mockResolvedValue(latest);
  const result = await resolveCommitmentHydration({
    data: [{ id: 'old' }], revision: 0, getRevision: () => 1, reload,
  });
  expect(reload).toHaveBeenCalledTimes(1);
  expect(result.data).toEqual(latest);
  expect(result.isCurrent()).toBe(true);
});

test('another mutation during the catch-up read rejects that response too', async () => {
  let revision = 1;
  const result = await resolveCommitmentHydration({
    data: [], revision: 0, getRevision: () => revision,
    reload: async () => { revision += 1; return [{ id: 'stale' }]; },
  });
  expect(result.isCurrent()).toBe(false);
});

test('a failed catch-up does not pretend to return an empty successful list', async () => {
  const result = await resolveCommitmentHydration({
    data: [], revision: 0, getRevision: () => 1, reload: async () => null,
  });
  expect(result.data).toBeNull();
});
