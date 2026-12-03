import { lazy, Suspense, useEffect, useState } from 'react';
import { authFetch } from '@/lib/queryClient';
import { isBrokerageProgram, labelsFor } from '@/pages/partnerProgramUtils';
import InPlacePanel from './InPlacePanel';

const PartnerAdminWorkspace = lazy(() => import('@/pages/PartnerAdminWorkspace'));
const FultonGraceRooms = lazy(() => import('@/components/FultonGraceRooms'));
const HelpRequests = lazy(() => import('@/pages/PartnerProgramPage').then((mod) => ({ default: mod.HelpRequests })));
const ContractMentorHome = lazy(() => import('@/pages/PartnerProgramPage').then((mod) => ({ default: mod.ContractMentorHome })));

export const LEADER_ROLES = Object.freeze(['admin', 'mentor']);

/** The first organization this member leads, preferring the active one. */
export function pickLeadership(entries = [], preferredOrgId = null) {
  const leading = (Array.isArray(entries) ? entries : []).filter((entry) =>
    entry?.organization?.organization_id && LEADER_ROLES.includes(String(entry?.membership?.role || '').toLowerCase()));
  if (!leading.length) return null;
  const chosen = leading.find((entry) => entry.organization.organization_id === preferredOrgId) || leading[0];
  return { org: chosen.organization, role: String(chosen.membership.role).toLowerCase() };
}

const nextOfficeHours = (rooms = []) => rooms
  .filter((room) => room?.kind === 'office_hours' && room.next_occurrences?.[0])
  .map((room) => ({ name: room.name, at: Date.parse(room.next_occurrences[0]) }))
  .filter((room) => Number.isFinite(room.at))
  .sort((a, b) => a.at - b.at)[0] || null;

const whenLabel = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * "Team today" on Today, for leaders only: who is sprinting now, the next
 * office hours and open help requests. The full Leadership view expands in
 * place underneath (?panel=team).
 */
export default function TeamToday({ leadership, user, expanded = false, onToggle }) {
  const org = leadership?.org;
  const role = leadership?.role;
  const brokerage = isBrokerageProgram(org);
  const [summary, setSummary] = useState(null);
  const [help, setHelp] = useState(null);
  const [officeHours, setOfficeHours] = useState(null);

  useEffect(() => {
    if (!org?.organization_id) return undefined;
    let cancelled = false;
    const id = encodeURIComponent(org.organization_id);
    const load = () => {
      if (brokerage) {
        authFetch(`/api/partner-organizations/${id}/execution-summary`)
          .then((data) => { if (!cancelled) setSummary(data || { agents: [] }); })
          .catch(() => { if (!cancelled) setSummary({ agents: [], error: true }); });
      }
      authFetch(`/api/partner-organizations/${id}/help-requests?status=open`)
        .then((data) => { if (!cancelled) setHelp(Array.isArray(data?.requests) ? data.requests : []); })
        .catch(() => { if (!cancelled) setHelp([]); });
      if (org.slug === 'fulton-grace') {
        authFetch('/api/fulton-grace/rooms')
          .then((data) => { if (!cancelled) setOfficeHours(nextOfficeHours(data?.rooms)); })
          .catch(() => { if (!cancelled) setOfficeHours(null); });
      }
    };
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [org?.organization_id, org?.slug, brokerage]);

  if (!org) return null;
  const agents = summary?.agents || [];
  const sprinting = agents.filter((agent) => agent.sprinting_now);
  const memberWord = brokerage ? 'agent' : (labelsFor(org).member || 'member').toLowerCase();
  const sprintLine = summary === null && brokerage
    ? 'Loading your team…'
    : brokerage && !agents.length
      ? `No ${memberWord}s yet. Invite your first.`
      : sprinting.length
        ? `${sprinting.length} sprinting now: ${sprinting.slice(0, 3).map((agent) => String(agent.name || 'Agent').split(/\s+/)[0]).join(', ')}${sprinting.length > 3 ? '…' : ''}`
        : 'Nobody sprinting right now';
  const helpCount = help?.length || 0;
  const details = [
    officeHours ? `Office hours ${whenLabel(officeHours.at)}` : null,
    help === null ? null : helpCount ? `${helpCount} help ${helpCount === 1 ? 'request' : 'requests'}` : 'No open help requests',
  ].filter(Boolean).join(' · ');

  return (
    <>
      <div className="mb-5 rounded-[18px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3" data-testid="today-team">
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls="today-panel-team"
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action"
          data-testid="today-team-open">
          <span className="min-w-0">
            <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">Team today</span>
            <span className="block truncate text-sm font-semibold text-[var(--ink)]" data-testid="today-team-sprinting">{sprintLine}</span>
            {details && <span className="block truncate text-xs text-[var(--text-secondary)]" data-testid="today-team-details">{details}</span>}
          </span>
          <span className="shrink-0 text-sm font-semibold text-[var(--ink)] underline underline-offset-4">{expanded ? 'Collapse' : 'Leadership'}</span>
        </button>
      </div>
      {expanded && (
        <InPlacePanel id="team" title={role === 'admin' ? 'Leadership' : 'My agents'} onClose={onToggle}>
          <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-[var(--section-tint)]" />}>
            {role === 'admin' ? (
              <>
                <PartnerAdminWorkspace org={org} friendlyEmpty />
                {brokerage && org.slug === 'fulton-grace' && <FultonGraceRooms officeHoursOnly user={user} className="mt-5" />}
                <HelpRequests orgId={org.organization_id} role="admin" labels={labelsFor(org)} org={org} />
              </>
            ) : <ContractMentorHome org={org} friendlyEmpty />}
          </Suspense>
        </InPlacePanel>
      )}
    </>
  );
}
