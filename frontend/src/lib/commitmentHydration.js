// A startup read can finish after a member has already changed their list.
// Re-read once rather than replace that newer list with the older snapshot.
export async function resolveCommitmentHydration({ data, revision, getRevision, reload }) {
  let acceptedRevision = revision;
  let currentData = data;
  if (getRevision() !== acceptedRevision) {
    acceptedRevision = getRevision();
    currentData = await reload();
  }
  return {
    data: currentData,
    isCurrent: () => acceptedRevision === getRevision(),
  };
}
