import { lazy, Suspense, useState } from 'react';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import SideSheet from './SideSheet';
import QuickSettings from './QuickSettings';
import { WIDE_SHEETS } from '@/lib/todayNav';
import ProfileCompletionSection from '../ProfileCompletionSection';

const NotificationSettings = lazy(() => import('@/components/NotificationSettings'));
const MemberMessages = lazy(() => import('@/components/MemberMessages'));
const BillingPage = lazy(() => import('@/components/BillingPage'));
const UserProfilePage = lazy(() => import('@/components/community/UserProfilePage'));

export const SHEET_TITLES = Object.freeze({
  settings: 'Settings',
  messages: 'Messages',
  profile: 'Profile',
  billing: 'Billing',
  schedule: 'Schedule',
  plans: 'Plans',
  projects: 'Projects',
});

const Loading = () => <div className="h-24 animate-pulse rounded-2xl bg-[var(--section-tint)]" aria-label="Loading" />;

function ProfileSheetBody({ user, isDarkMode }) {
  const [full, setFull] = useState(false);
  const name = user?.name || [user?.first_name, user?.last_name].filter(Boolean).join(' ');
  return (
    <div data-testid="profile-sheet">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--section-tint)] text-lg font-semibold">
          {user?.picture ? <img src={user.picture} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : (name || user?.email || '?').charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{name || 'Your profile'}</p>
          {user?.email && <p className="truncate text-sm text-[var(--text-secondary)]">{user.email}</p>}
        </div>
      </div>
      <ProfileCompletionSection user={user} showWhenComplete />
      <button type="button" aria-expanded={full} onClick={() => setFull((open) => !open)} className="min-h-11 text-sm font-semibold underline underline-offset-4" data-testid="profile-sheet-full">
        {full ? 'Hide full profile' : 'Full profile'}
      </button>
      {full && <div className="mt-3"><Suspense fallback={<Loading />}><UserProfilePage isDarkMode={isDarkMode} user={user} /></Suspense></div>}
    </div>
  );
}

/**
 * Sheets that open over Today (?sheet=...). Account sheets are built here;
 * the planning sheets (Schedule, Plans, Projects) come in as `pageSheets`
 * from the shell, which owns their data and access rules.
 */
export default function TodaySheets({ sheet, onClose, user, isDarkMode, setIsDarkMode, pageSheets = {}, brandStyle }) {
  const roomPreview = useRoomTaskSelection();
  const open = Boolean(sheet && SHEET_TITLES[sheet]);
  let body = null;
  if (sheet === 'settings') {
    body = (
      <QuickSettings
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        fullSettings={<Suspense fallback={<Loading />}><NotificationSettings isDarkMode={isDarkMode} user={user} /></Suspense>}
      />
    );
  } else if (sheet === 'messages') {
    body = <Suspense fallback={<Loading />}><MemberMessages user={user} isDarkMode={isDarkMode}
      initialRecipient={roomPreview?.enabled ? roomPreview.messageTarget : null} /></Suspense>;
  } else if (sheet === 'profile') {
    body = <ProfileSheetBody user={user} isDarkMode={isDarkMode} />;
  } else if (sheet === 'billing') {
    body = <Suspense fallback={<Loading />}><BillingPage /></Suspense>;
  } else if (pageSheets[sheet]) {
    body = <div className="min-w-0" data-testid={`${sheet}-sheet`}><Suspense fallback={<Loading />}>{pageSheets[sheet]}</Suspense></div>;
  }
  return (
    <SideSheet open={open} onClose={onClose} title={SHEET_TITLES[sheet] || 'Account'} testId={`today-sheet-${sheet || 'none'}`} wide={WIDE_SHEETS.includes(sheet)} style={brandStyle}>
      {body}
    </SideSheet>
  );
}
