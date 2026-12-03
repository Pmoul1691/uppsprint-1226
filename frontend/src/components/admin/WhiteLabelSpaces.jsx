import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import oneDayLogo from '@/assets/oneday-logo.svg';

export default function WhiteLabelSpaces({ API_URL = '', token }) {
  const [spaces, setSpaces] = useState(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    let sequence = 0;
    setError(false);
    setSpaces(null);
    const load = () => {
      const request = ++sequence;
      return fetch(`${API_URL || ''}/api/admin/white-label-spaces`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    }).then(async response => {
      if (!response.ok) throw new Error('Unavailable');
      const data = await response.json();
      if (!Array.isArray(data.spaces)) throw new Error('Invalid response');
      if (current && request === sequence) { setSpaces(data.spaces); setError(false); }
    }).catch(err => {
      if (current && request === sequence && err.name !== 'AbortError') setError(true);
    });
    };
    load();
    const interval = window.setInterval(load, 60000);
    window.addEventListener('focus', load);
    return () => { current = false; controller.abort(); window.clearInterval(interval); window.removeEventListener('focus', load); };
  }, [API_URL, token, retry]);

  return <section aria-labelledby="white-label-spaces-heading" data-testid="white-label-spaces"
    className="mb-6 min-w-0 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]">
    <div className="border-b border-[var(--border-light)] px-5 py-4 sm:px-6">
      <h2 id="white-label-spaces-heading" className="text-xl font-semibold text-[var(--text-primary)]">White-label spaces</h2>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">Activity means a completed Sprint or Commitment in the last 7 days.</p>
    </div>
    {error ? <div className="p-5 text-sm" role="alert">Spaces could not be loaded.{' '}
      <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Try again</button>
    </div> : spaces === null ? <p className="p-5 text-sm text-[var(--text-secondary)]" role="status">Loading spaces…</p> :
      spaces.length === 0 ? <p className="p-5 text-sm text-[var(--text-secondary)]">No branded spaces yet.</p> :
      <ul className="divide-y divide-[var(--border-light)]">
        {spaces.map(space => {
          const logo = space.logo_url || (space.slug === 'oneday' ? oneDayLogo : null);
          const fields = [
            ['Type', space.type], ['Branding', space.branding],
            ['Public address', <a href={space.public_url} target="_blank" rel="noopener noreferrer" className="break-all underline">{space.public_url.replace(/^https?:\/\//, '')}</a>],
            ['Active members', <>{space.active_members}{space.seats?.over_limit && <span className="mt-1 block text-xs" role="status">{space.seats.label}</span>}</>], ['Active in last 7 days', space.recent_active_members],
            ['Complimentary Pro', space.complimentary_pro ? 'Yes' : 'No'], ['Status', space.status],
          ];
          return <li key={space.id} data-testid={`white-label-space-${space.slug}`}
            className="grid min-w-0 grid-cols-2 items-start gap-4 px-5 py-5 sm:px-6 xl:grid-cols-[minmax(0,1.5fr)_repeat(7,minmax(0,1fr))_auto]">
            <div className="col-span-2 flex min-w-0 items-center gap-3 xl:col-span-1">
              {logo ? <img src={logo} alt={`${space.name} logo`} className="h-10 w-14 shrink-0 object-contain" /> :
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-[var(--border-light)] text-sm">{space.name.charAt(0)}</span>}
              <h3 className="min-w-0 break-words text-sm font-semibold">{space.name}</h3>
            </div>
            {fields.map(([label, value]) => <dl key={label} className="min-w-0">
              <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
              <dd className="mt-1 break-words text-sm text-[var(--text-primary)]">{value}</dd>
            </dl>)}
            <Link to={space.manage_url} aria-label={`Manage ${space.name}`} className="text-sm underline">Manage</Link>
          </li>;
        })}
      </ul>}
  </section>;
}
