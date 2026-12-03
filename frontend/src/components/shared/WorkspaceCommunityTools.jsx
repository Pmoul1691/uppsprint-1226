import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '@/lib/queryClient';
import { EmptyState, InlineError, Stage1Button, StatusPill } from './Stage1Components';

export const buildHelpRequestPayload = (message) => ({ message: String(message).trim() });
const Panel = ({ children, ...props }) => <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" {...props}>{children}</section>;
const control = 'min-h-11 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]';

function SharedActivity({ apiBase }) {
  const [period, setPeriod] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setError(false);
    setData(null);
    authFetch(`${apiBase}/scoreboard?days=${period}`).then((result) => {
      if (current) setData(result);
    }).catch(() => current && setError(true));
    return () => { current = false; };
  }, [apiBase, period, retry]);
  const community = data?.community || {};
  return <Panel data-testid="community-summary">
    <h2 className="font-display text-xl font-semibold">Shared activity</h2>
    <p className="mt-2 text-sm text-[var(--ink-2)]">Aggregated activity, never a ranking.</p>
    <div className="my-4 flex flex-wrap gap-2" role="group" aria-label="Activity period">
      {[7, 30, 90].map((days) => <Stage1Button key={days} data-testid={`period-${days}`} aria-pressed={period === days} onClick={() => setPeriod(days)}>{days} days</Stage1Button>)}
    </div>
    {error ? <><InlineError>Shared activity is unavailable right now.</InlineError><Stage1Button onClick={() => setRetry((value) => value + 1)} className="mt-3">Try again</Stage1Button></> : !data ? <p role="status">Loading shared activity…</p> : <>
      <p data-testid="community-focus-minutes" className="font-display text-[40px] font-semibold leading-[44px] tabular-nums">{Number(community.focus_minutes || 0).toLocaleString()} <span className="text-base font-normal text-[var(--ink-2)]">minutes focused</span></p>
      <dl className="mt-6 space-y-3">
        {[['focus_minutes', 'Focus minutes'], ['sprints', 'Sprints'], ['commitments_completed', 'Commitments completed'], ['room_visits', 'Room visits']].map(([key, label]) => <div key={key} data-testid={`metric-${key}`} className="flex items-center justify-between gap-4 border-t border-[var(--line)] pt-3"><dt className="text-sm text-[var(--ink-2)]">{label}</dt><dd className="font-display tabular-nums">{Number(community[key] || 0).toLocaleString()}</dd></div>)}
      </dl>
    </>}
  </Panel>;
}

function HelpRequests({ apiBase, canRespond = false }) {
  const [status, setStatus] = useState('open');
  const [requests, setRequests] = useState(null);
  const [message, setMessage] = useState('');
  const [responses, setResponses] = useState({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    setRequests(null);
    authFetch(`${apiBase}/help-requests?status=${status}`).then((result) => {
      if (current) setRequests(Array.isArray(result) ? result : result?.requests || []);
    }).catch(() => current && setError('Help requests are not available right now.'));
    return () => { current = false; };
  }, [apiBase, status, revision]);
  const mutate = useCallback(async (path, method, body, success) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await authFetch(path, { method, body: JSON.stringify(body) });
      if (method === 'POST') setMessage('');
      setFeedback(success);
      setRevision((value) => value + 1);
    } catch { setError('We could not save that request. Try again.'); }
    finally { setBusy(false); }
  }, [busy]);
  const update = (id, nextStatus, response) => mutate(`${apiBase}/help-requests/${id}`, 'PATCH', { status: nextStatus, ...(response ? { response } : {}) }, nextStatus === 'closed' ? 'Request closed.' : 'Response saved.');
  return <Panel data-testid="help-requests">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h2 className="font-display text-xl font-semibold">Help requests</h2><p className="mt-2 text-sm text-[var(--ink-2)]">{canRespond ? 'Respond with a useful next step.' : 'Send a note when you need support. You can keep working while you wait.'}</p></div>
      <select className={control} aria-label="Request status" data-testid="select-request-status" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="open">Open</option><option value="in_progress">In progress</option><option value="closed">Closed</option><option value="all">All requests</option>
      </select>
    </div>
    {!canRespond && <form className="mt-6" onSubmit={(event) => {
      event.preventDefault();
      if (message.trim()) mutate(`${apiBase}/help-requests`, 'POST', buildHelpRequestPayload(message), 'Your request has been sent.');
    }}>
      <label htmlFor="help-message" className="text-sm font-medium">What would be useful right now?</label>
      <textarea id="help-message" data-testid="input-help-message" value={message} onChange={(event) => setMessage(event.target.value)} rows={3} className={`${control} mt-2 w-full py-3`} />
      <Stage1Button data-testid="button-create-help-request" disabled={busy || !message.trim()} className="mt-3">Ask for help</Stage1Button>
    </form>}
    {feedback && <p role="status" className="mt-4 text-sm">{feedback}</p>}
    {error && <div className="mt-4"><InlineError>{error}</InlineError><Stage1Button className="mt-3" onClick={() => setRevision((value) => value + 1)}>Try again</Stage1Button></div>}
    <div className="mt-6 space-y-4">
      {!requests && !error ? <p role="status">Loading requests…</p> : requests?.length === 0 ? <div data-testid="help-empty"><EmptyState title="No requests here." /></div> : requests?.map((item) => {
        const id = item.request_id || item.id;
        return <article key={id} data-testid={`help-request-${id}`} className="rounded-2xl border border-[var(--line)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">{item.student?.name && <strong className="text-sm">{item.student.name}</strong>}<StatusPill>{String(item.status || 'open').replaceAll('_', ' ')}</StatusPill>{item.created_at && <time className="text-xs text-[var(--ink-3)]">{new Date(item.created_at).toLocaleDateString()}</time>}</div>
          <p className="mt-3 break-words">{item.message}</p>
          {item.mentor_response && <p className="mt-3 border-l-2 border-[var(--line-strong)] pl-3 text-sm"><strong>Mentor note</strong><br />{item.mentor_response}</p>}
          {item.status !== 'closed' && (canRespond ? <div className="mt-4 flex flex-wrap gap-2">
            <input aria-label={`Response to ${item.message}`} className={`${control} min-w-0 flex-1`} value={responses[id] || ''} onChange={(event) => setResponses((old) => ({ ...old, [id]: event.target.value }))} />
            <Stage1Button data-testid={`button-respond-${id}`} disabled={busy} onClick={() => update(id, 'in_progress', responses[id])}>Save response</Stage1Button>
            <Stage1Button data-testid={`button-close-${id}`} disabled={busy} onClick={() => update(id, 'closed')}>Close</Stage1Button>
          </div> : <Stage1Button data-testid={`button-close-own-request-${id}`} className="mt-4" disabled={busy} onClick={() => update(id, 'closed')}>Close request</Stage1Button>)}
        </article>;
      })}
    </div>
  </Panel>;
}

// The caller supplies an authorized capability, never a host or brand name.
export default function WorkspaceCommunityTools({ apiBase, userId, canRespond = false }) {
  return <div key={userId} className="space-y-6"><SharedActivity apiBase={apiBase} /><HelpRequests apiBase={apiBase} canRespond={canRespond} /></div>;
}
