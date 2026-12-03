import { PoweredByUpSprint } from './PartnerAttribution';
import SiteBrandIdentity from './shared/SiteBrandIdentity';
import { SITE_BRANDS, siteBrandStyle } from '@/lib/siteBrand';
import { HeroRoomPreview, LeadershipPreview, STEP_PREVIEWS } from './FultonGraceHomepagePreviews';

const STEPS = [
  ['01', 'Choose a Commitment', 'Call back 5 expired listings'],
  ['02', 'Focus in a Sprint', 'Focus for up to 75 minutes, then take 15 minutes to recover.'],
  ['03', 'Work alongside other agents', 'Join a live Room with Fulton Grace colleagues.'],
];
const panel = 'min-w-0 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-7';

// Signed-out Fulton Grace only. The rest of the shared migration stays intact.
export default function FultonGracePublicHomepage({ org, onSignIn }) {
  const officeHours = String(org.office_hours_label || '').trim();
  const officeHoursText = officeHours
    ? (/^office hours:/i.test(officeHours) ? officeHours : `Office hours: ${officeHours}`)
    : 'Office hours: Mondays and Wednesdays, 8:30–9:30 AM Central';
  return <main className="min-h-[100dvh] bg-[var(--canvas)] px-6 py-8 text-[var(--ink)]" data-testid="fulton-grace-public-entry"
    style={{ ...siteBrandStyle(SITE_BRANDS.fultongrace), '--app-action': '#043B87' }}>
    <div className="mx-auto w-full max-w-6xl">
      <header className="mb-8 flex min-h-14 items-center"><SiteBrandIdentity brandOverride={SITE_BRANDS.fultongrace} /></header>
      <div className="space-y-6" data-testid="fulton-grace-public-visual">
        <div className="grid items-center gap-6 lg:grid-cols-[1.05fr_.95fr]">
          <section className={panel}>
            <p className="text-sm font-semibold text-[#043B87]">Fulton Grace Focus</p>
            <h1 className="mt-4 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Make room for the work that grows your business.</h1>
            <p className="mt-5 text-base leading-7 text-[var(--ink-2)]">Fulton Grace agents choose a clear Commitment, focus in a Sprint, and work alongside other Fulton Grace agents in a live Room.</p>
            <p className="mt-5 text-sm font-medium text-[var(--ink-2)]" data-testid="fulton-grace-office-hours">{officeHoursText}</p>
            <div className="mt-7 space-y-4">
              <p className="text-sm leading-6 text-[var(--ink-2)]">Sign in with your @fultongrace.com email. Your verified work email gives you Agent access automatically.</p>
              <button type="button" onClick={onSignIn} data-testid="button-public-entry-action" className="inline-flex min-h-11 max-w-full items-center justify-center rounded-full bg-[#043B87] px-6 py-3 text-center text-base font-semibold text-white hover:bg-[#032E69] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#043B87]">Sign in with your work email</button>
            </div>
          </section>
          <HeroRoomPreview />
        </div>
        <section className={panel} aria-labelledby="fulton-grace-how">
          <h2 id="fulton-grace-how" className="font-display text-xl font-semibold">How it works</h2>
          <ol className="mt-6 grid gap-7 md:grid-cols-3">{STEPS.map(([number, title, copy], index) => {
            const Preview = STEP_PREVIEWS[index];
            return <li key={number} className="flex min-w-0 flex-col gap-4" data-testid={`fulton-grace-step-${number}`}>
              <div className="flex gap-3"><span className="font-heading text-sm text-[#043B87]">{number}</span><div className="min-w-0"><h3 className="font-display text-lg font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-[var(--ink-2)]">{copy}</p></div></div>
              <Preview />
            </li>;
          })}</ol>
        </section>
        <section aria-label="Leadership preview" className="mx-auto w-full max-w-xl"><LeadershipPreview /></section>
      </div>
      <footer className="mt-10 border-t border-[var(--line)] py-6"><PoweredByUpSprint /></footer>
    </div>
  </main>;
}
