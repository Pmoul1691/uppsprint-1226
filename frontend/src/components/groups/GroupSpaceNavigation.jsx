import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const linkClass = 'rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold hover:bg-[var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]';

export default function GroupSpaceNavigation({ spaceId, api }) {
  const [context, setContext] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    setContext(null);
    setFailed(false);
    const refresh = async () => {
      const request = ++sequence;
      try {
        const result = await api('/api/coaching-week/context');
        if (active && request === sequence) {
          setContext(result);
          setFailed(false);
        }
      } catch {
        if (active && request === sequence) {
          setContext(null);
          setFailed(true);
        }
      }
    };
    refresh();
    const interval = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [spaceId, api, retry]);

  const hasCoaching = context?.enabled &&
    String(context.organization?.organization_id) === String(spaceId);
  const destination = `/coaching-week?space=${encodeURIComponent(spaceId)}`;
  return <div className="space-y-3" data-testid="group-space-navigation">
    <nav aria-label="Room navigation" className="flex flex-wrap gap-2">
      <a href="#shared-progress" className={linkClass} onClick={() => {
        // Shared progress lives in a collapsible panel; open it before jumping.
        const panel = document.getElementById('group-workspace-progress-details');
        if (panel && !panel.open) panel.open = true;
      }}>Shared progress</a>
      {hasCoaching && <>
        <Link to={`${destination}#classroom`} className={linkClass}>Classroom</Link>
        <Link to={`${destination}#mentors`} className={linkClass}>Mentors</Link>
      </>}
    </nav>
    {failed && <p role="status" className="text-sm text-[var(--text-secondary)]">
      Classroom and mentor access could not be checked.{' '}
      <button type="button" className="font-semibold underline" onClick={() => setRetry(value => value + 1)}>Try again</button>
    </p>}
  </div>;
}
