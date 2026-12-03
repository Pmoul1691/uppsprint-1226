import { publishRoomTask } from './roomTaskMetadata';
test('concurrent Today and Room writes preserve completed work and other metadata', async () => {
  const participant = { metadata: JSON.stringify({ picture: 'picture', commitments: ['A', 'B'], completed: ['Old'] }) };
  participant.setMetadata = jest.fn(async value => { await Promise.resolve(); participant.metadata = value; });
  await Promise.all([
    publishRoomTask(participant, { id: 'b', title: 'B' }, 'A'),
    publishRoomTask(participant, { id: 'b', title: 'B' }),
  ]);
  expect(JSON.parse(participant.metadata)).toEqual({
    picture: 'picture', commitments: ['B'], completed: ['Old', 'A'], active_commitment_id: 'b',
  });
});
test('a failed transport does not prevent the next write and malformed metadata is safe', async () => {
  const participant = { metadata: 'null', setMetadata: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce() };
  await expect(publishRoomTask(participant, { id: 'a', title: 'A' })).rejects.toThrow('offline');
  await publishRoomTask(participant, { id: 'b', title: 'B' });
  expect(JSON.parse(participant.setMetadata.mock.calls[1][0]).active_commitment_id).toBe('b');
});
