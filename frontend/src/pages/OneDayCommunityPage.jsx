import { useNavigate } from 'react-router-dom';
import OneDayFirstLoginSetup from '@/components/oneday/OneDayFirstLoginSetup';
import WorkspaceRoomWelcome from '@/components/groups/WorkspaceRoomWelcome';
import WorkspaceCommunityTools from '@/components/shared/WorkspaceCommunityTools';
import { Stage1Button } from '@/components/shared/Stage1Components';
import { getWorkspaceRoom } from '@/lib/workspaceRooms';
export { buildHelpRequestPayload } from '@/components/shared/WorkspaceCommunityTools';

export const getOneDayRole = (user) => {
  if (user?.oneday_is_admin) return 'admin';
  if (user?.oneday_is_mentor) return 'mentor';
  const role = String(user?.oneday_role || '').toLowerCase();
  const staffRole = String(user?.oneday_staff_role || '').toLowerCase();
  if (role === 'mentor' || (role === 'admin' && staffRole === 'mentor')) return 'mentor';
  return role === 'admin' ? 'admin' : 'student';
};

// Membership is still enforced by the route and each existing API.
// All member roles keep the same member view, not staff or leadership access.
export default function OneDayCommunityPage({ user, onOpenRooms }) {
  const navigate = useNavigate();
  if (user?.oneday_cohort_member !== true) return null;
  const userId = user.user_id || user.id;
  return <div className="space-y-6" data-testid="oneday-community-page">
    <WorkspaceRoomWelcome user={user} configuration={getWorkspaceRoom('oneday')} />
    <OneDayFirstLoginSetup key={userId} user={user} />
    <details open className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">Community and support</summary>
      <div className="mt-4 space-y-6">
        <Stage1Button onClick={onOpenRooms || (() => navigate('/coworking'))} data-testid="button-open-rooms">Open Rooms</Stage1Button>
        <WorkspaceCommunityTools apiBase="/api/oneday" userId={userId} />
      </div>
    </details>
  </div>;
}
