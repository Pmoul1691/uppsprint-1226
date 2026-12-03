import React, { useState, useEffect, useRef } from 'react';
import MembershipEntryCard from '@/components/shared/MembershipEntryCard';

export const SOBER_SPACE_ID = 'group_space_sober-productivity-group';

export default function GroupSpaceLinkJoin({ api, onJoined, autoJoin = false }) {
  const attempted = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const join = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/group-spaces/${SOBER_SPACE_ID}/join`, {
        method: 'POST', body: JSON.stringify({}),
      });
      const result = await onJoined();
      if (!result?.spaces?.some(space => space.space_id === SOBER_SPACE_ID && space.is_member)) {
        throw new Error('Your membership was saved, but the space could not be loaded. Try again.');
      }
    } catch (failure) {
      setError(failure.message || 'Could not join. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (autoJoin && !attempted.current) {
      attempted.current = true;
      void join();
    }
  });
  return <MembershipEntryCard
    title="Join Sober Founders"
    description="No code needed. Anyone with this link can join. Other members can see your name and only the Commitments you choose to share."
    accessNote="Joining gives you free Pro access with no expiration. No member code needed. Any existing paid subscription stays unchanged."
    actionLabel="Join Sober Founders free"
    busy={busy} error={error} onJoin={join} testId="group-space-link-join"
  />;
}
