import { CheckCircle2, Circle, MicOff, Users, VideoOff } from 'lucide-react';
import UltradianDial from './UltradianDial';

// Restored from uniform-design-stage-4-before. These are static product
// illustrations, never live participants or a second timer implementation.
const BLUE = '#043B87';
const AGENTS = [
  { initials: 'AK', title: 'Call back 5 expired listings' },
  { initials: 'MR', title: "Follow up with Saturday's open-house leads" },
  { initials: 'JT', title: 'Prep the Lincoln Park CMA' },
  { initials: 'LS', title: 'Update 10 CRM contacts' },
];
const Avatar = ({ initials }) => <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#043B87] text-xs font-semibold text-white">{initials}</span>;

export function HeroRoomPreview() {
  return <figure className="m-0 min-w-0" data-testid="fulton-grace-hero-room" aria-label="Product preview of a Fulton Grace Focus Room with four sample agents">
    <div className="rounded-2xl border border-[#244D84] bg-[#032C66] p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="font-display font-semibold text-white">Fulton Grace Focus</p>
        <span className="text-sm text-white/80">4 agents</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {AGENTS.map((agent, index) => <div key={agent.initials} data-testid="fulton-grace-sample-agent" className="min-w-0 rounded-2xl border border-[#3864A0] bg-[#0A4296] p-3 sm:p-4">
          <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2364B4] text-xs font-semibold text-white">{agent.initials}</span>
          <p className="mt-3 text-xs text-white/70">Sample agent {String.fromCharCode(65 + index)}</p>
          <p className="mt-1 min-h-[80px] break-words text-sm font-medium leading-5 text-white">{agent.title}</p>
          <div aria-label="Microphone and camera off" className="mt-3 flex gap-3 text-white/70"><MicOff size={16} strokeWidth={1.5} /><VideoOff size={16} strokeWidth={1.5} /></div>
        </div>)}
      </div>
      <p className="mt-4 font-heading text-xl font-medium tabular-nums text-[#DBEAFE]" data-testid="fulton-grace-preview-timer">52:10 <span className="text-sm">· Focus</span></p>
    </div>
    <figcaption className="mt-3 text-center text-xs text-[var(--ink-2)]">Product preview · sample agents, not live activity</figcaption>
  </figure>;
}

function CommitmentPreview() {
  return <div className="flex min-h-[148px] items-center rounded-2xl bg-[var(--paper)] p-3" role="img" aria-label="Sample Commitment row: Call back 5 expired listings, due today, with a Focus on this button">
    <div className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
      <Circle size={18} strokeWidth={1.5} className="shrink-0 text-[var(--ink-3)]" />
      <div className="min-w-0 flex-1"><p className="text-sm font-medium">Call back 5 expired listings</p><p className="text-xs text-[var(--ink-3)]">Today</p></div>
      <span className="shrink-0 rounded-full bg-[#043B87] px-3 py-2 text-xs font-semibold text-white">Focus on this</span>
    </div>
  </div>;
}
function TimerPreview() {
  return <div className="flex min-h-[148px] items-center justify-center rounded-2xl bg-[var(--paper)] p-2" role="img" aria-label="Sample Today timer reading 75:00, working on Call back 5 expired listings">
    <UltradianDial remaining={75 * 60} executeMin={75} recoverMin={15} dialClassName="h-32 w-32" label="Call back 5 expired listings" showLegend={false} execColor={BLUE} />
  </div>;
}
function RoomStripPreview() {
  return <div className="flex min-h-[148px] items-center rounded-2xl bg-[var(--paper)] p-3" role="img" aria-label="Sample Room strip: three agents focusing in Fulton Grace Focus">
    <div className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
      <div className="flex -space-x-1">{AGENTS.slice(0, 3).map(agent => <Avatar key={agent.initials} initials={agent.initials} />)}</div>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">Fulton Grace Focus</p><p className="flex items-center gap-1 text-xs text-[var(--ink-2)]"><Users size={13} strokeWidth={1.5} />3 agents focusing</p></div>
      <span className="rounded-full bg-[#043B87] px-3 py-2 text-xs font-semibold text-white">Join</span>
    </div>
  </div>;
}
export const STEP_PREVIEWS = [CommitmentPreview, TimerPreview, RoomStripPreview];

export function LeadershipPreview() {
  const rows = [
    { ...AGENTS[0], title: AGENTS[2].title, done: true },
    { ...AGENTS[1], done: false },
    { ...AGENTS[2], title: AGENTS[3].title, done: true },
  ];
  return <figure className="m-0" data-testid="fulton-grace-leadership-teaser">
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5" role="img" aria-label="Sample leadership view, Agent follow-through: three sample agents with today's Commitment. Two are done and one is in progress.">
      <p className="text-xs font-semibold text-[#043B87]">Leadership</p>
      <h2 className="mt-1 font-display text-xl font-semibold">Agent follow-through</h2>
      <p className="text-sm text-[var(--ink-2)]">Today’s Commitments</p>
      <ul className="mt-3 divide-y divide-[var(--line)]">{rows.map((row, index) => <li key={row.initials} className="flex items-center gap-3 py-3" data-testid="fulton-grace-sample-leader-row">
        <Avatar initials={row.initials} />
        <div className="min-w-0 flex-1"><p className="text-xs text-[var(--ink-3)]">Agent {String.fromCharCode(65 + index)}</p><p className="break-words text-sm font-medium">{row.title}</p></div>
        {row.done ? <span className="flex shrink-0 items-center gap-1 text-xs text-[var(--recovery-text)]"><CheckCircle2 size={14} strokeWidth={1.5} />Done</span>
          : <span className="flex shrink-0 items-center gap-1 text-xs text-[#043B87]"><Circle size={14} strokeWidth={1.5} />In progress</span>}
      </li>)}</ul>
    </div>
    <figcaption className="mt-2 text-xs text-[var(--ink-2)]">Sample leadership view · sample agents, not live data</figcaption>
  </figure>;
}
