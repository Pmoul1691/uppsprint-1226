import { MicOff, VideoOff } from 'lucide-react';

// A deliberately static illustration, not a claim about live attendance.
// Use the same semantic tokens as the member Room instead of a separate theme.
export default function SharedRoomPreview() {
  return <div className="rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4 sm:p-6" data-testid="shared-room-preview" aria-label="Illustrative Room preview">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
      <p className="font-display text-xl font-semibold">Sprint Room</p>
      <p className="font-display text-[28px] font-medium leading-[34px] tabular-nums text-[var(--ink)]">48:00</p>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      {[{ name: 'You', initials: 'Y', title: 'Prepare the proposal' }, { name: 'Member', initials: 'M', title: 'Review the next steps' }].map(person =>
        <div key={person.name} className="min-w-0 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4">
          <div aria-hidden="true" className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--line-strong)] text-base font-medium">{person.initials}</div>
          <p className="mt-3 text-center text-sm font-medium">{person.name}</p>
          <p className="mt-2 break-words text-sm leading-5 text-[var(--ink-2)]">{person.title}</p>
          <div aria-label="Microphone and camera off" className="mt-3 flex justify-center gap-3 text-[var(--ink-3)]">
            <MicOff size={16} strokeWidth={1.5} aria-hidden="true" /><VideoOff size={16} strokeWidth={1.5} aria-hidden="true" />
          </div>
        </div>)}
    </div>
  </div>;
}
