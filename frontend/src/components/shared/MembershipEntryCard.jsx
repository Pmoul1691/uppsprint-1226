import { useSiteBrand } from '@/context/SiteBrandContext';
import { InlineError, Stage1Button } from './Stage1Components';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';

export default function MembershipEntryCard({ title, description, accessNote, actionLabel, busy, error, onJoin, testId }) {
  const brand = useSiteBrand();
  return <section className="mx-auto max-w-[640px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid={testId}>
    <img src={brand.logo} alt={`${brand.displayName} logo`} className="mb-6 h-12 w-auto max-w-full object-contain" />
    <h2 className="font-display text-[28px] font-semibold leading-[34px]">{title}</h2>
    <p className="mt-3 text-base leading-6 text-[var(--ink-2)]">{description}</p>
    {accessNote && <p className="mt-2 text-sm leading-5 text-[var(--ink-2)]">{accessNote}</p>}
    {error && <InlineError className="mt-4">{error}</InlineError>}
    <Stage1Button variant="primary" disabled={busy} onClick={onJoin} data-testid="button-join-by-link" className="mt-6">
      {busy ? 'Joining…' : actionLabel}
    </Stage1Button>
    <PoweredByUpSprint className="mt-6 justify-center" />
  </section>;
}
