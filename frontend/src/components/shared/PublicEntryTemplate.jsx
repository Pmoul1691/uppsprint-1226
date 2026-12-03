import { lazy, Suspense, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { siteBrandStyle } from '@/lib/siteBrand';
import { PUBLIC_ENTRY_CONTENT } from './sharedEntryContent';
import { PoweredByUpSprint } from '@/components/PartnerAttribution';
import { InlineError, Stage1Button } from '@/components/shared/Stage1Components';
import SharedRoomPreview from './SharedRoomPreview';

const FocusQuizPopup = lazy(() => import('@/components/ultradia/FocusQuizPopup'));
const NavigationLink = Link || (({ to, ...props }) => <a href={to} {...props} />);

export default function PublicEntryTemplate({
  contentKey = 'upsprint',
  brandOverride,
  destination,
  homeDestination = '/',
  signInDestination,
  signInLabel,
  onBrandClick,
  preview = <SharedRoomPreview />,
  previewCaption = 'Room preview. Illustrative example, not live attendance.',
  signInTestId = 'link-public-entry-sign-in',
  actionTestId = 'button-public-entry-action',
  pageTestId = 'public-entry',
  previewTestId = 'public-entry-room-preview',
  onAction,
  onRetry,
  actionLabel,
  actionBusy = false,
  actionError = '',
  busyLabel = 'Please wait…',
  retryLabel = 'Try again',
  retryTestId,
  actionSectionId,
  actionSectionTestId,
  heroCopy,
}) {
  const resolvedBrand = useSiteBrand();
  const brand = brandOverride || resolvedBrand;
  const content = PUBLIC_ENTRY_CONTENT[contentKey] || PUBLIC_ENTRY_CONTENT.upsprint;
  const entryActionRef = useRef(null);
  const resolvedActionLabel = actionLabel || content.actionLabel;

  useEffect(() => {
    if (!heroCopy) return;
    const originals = [['name', 'description'], ['property', 'og:description'], ['name', 'twitter:description']].map(([attribute, key]) => {
      const existing = document.head.querySelector(`meta[${attribute}="${key}"]`);
      const tag = existing || document.createElement('meta');
      const previous = tag.getAttribute('content');
      if (!existing) { tag.setAttribute(attribute, key); document.head.appendChild(tag); }
      tag.setAttribute('content', heroCopy.description);
      return () => {
        if (!existing) tag.remove();
        else if (previous === null) tag.removeAttribute('content');
        else tag.setAttribute('content', previous);
      };
    });
    return () => originals.forEach(restore => restore());
  }, [heroCopy]);

  const triggerEntryAction = () => {
    const element = entryActionRef.current;
    const selector = 'button:not([disabled]), a[href]';
    const action = element?.matches(selector) ? element : element?.querySelector(selector);
    action?.click();
  };

  return (
    <main
      className="min-h-[100dvh] bg-[var(--canvas)] px-6 py-8 text-[var(--ink)]"
      data-entry-brand={brand.displayName}
      data-testid={pageTestId}
      style={{ ...siteBrandStyle(brand), '--app-action': 'var(--site-accent, var(--accent))' }}
    >
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-[640px] flex-col">
        <header className="flex min-h-14 items-center justify-between gap-4 border-b border-[var(--border-light)] pb-4">
          <NavigationLink
            to={homeDestination}
            onClick={onBrandClick}
            aria-label={`${brand.displayName} home`}
            className="inline-flex min-h-11 items-center gap-3 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
          >
            <img src={brand.logo} alt={`${brand.displayName} logo`} width={heroCopy ? 108 : undefined} height={heroCopy ? 36 : undefined} className="h-9 w-auto max-h-10 max-w-36 object-contain" />
            <span className="font-display text-base font-semibold text-[var(--ink)]">{brand.displayName}</span>
          </NavigationLink>
          {signInDestination && (
            <NavigationLink
              to={signInDestination}
              className="inline-flex min-h-11 items-center rounded-full px-3 text-sm text-[var(--ink-2)] underline-offset-4 hover:text-[var(--ink)] hover:underline"
              data-testid={signInTestId}
            >
              {signInLabel || content.signInLabel || 'Sign in'}
            </NavigationLink>
          )}
        </header>

        <section
          id={actionSectionId}
          data-testid={actionSectionTestId}
          className="flex flex-1 flex-col justify-center py-10"
          aria-labelledby="public-entry-title"
        >
          {content.eyebrow && <p className="mb-3 text-sm leading-5 text-[var(--ink-2)]">{content.eyebrow}</p>}
          <h1 id="public-entry-title" className={`font-display font-semibold tracking-[-0.025em] text-[var(--ink)] ${heroCopy ? 'text-[24px] leading-[30px] sm:text-[26px] sm:leading-[32px]' : 'text-[28px] leading-[34px]'}`}>
            {heroCopy?.headline || content.headline}
          </h1>
          <p className="mt-3 text-base leading-6 text-[var(--ink-2)]" data-testid="public-entry-description">
            {heroCopy?.description || content.description}
          </p>
          {content.accessNote && (
            <p className="mt-3 text-sm leading-5 text-[var(--ink-2)]">{content.accessNote}</p>
          )}
          {onAction ? (
            <div ref={entryActionRef} className="mt-6">
              {actionError && <InlineError className="mb-4" data-testid="public-entry-action-error">{actionError}</InlineError>}
              {actionBusy ? (
                <p role="status" className="mb-3 text-sm text-[var(--ink-2)]">{busyLabel}</p>
              ) : null}
              <Stage1Button
                type="button"
                variant="primary"
                onClick={actionError && onRetry ? onRetry : onAction}
                disabled={actionBusy}
                className="max-w-full px-6 py-3"
                ref={entryActionRef}
                data-testid={actionError && onRetry && retryTestId ? retryTestId : actionTestId}
              >
                {actionError ? retryLabel : resolvedActionLabel}
              </Stage1Button>
            </div>
          ) : destination ? (
            <div ref={entryActionRef} className="mt-6">
              <NavigationLink
                to={destination}
                className="inline-flex min-h-11 w-fit max-w-full items-center justify-center rounded-full bg-app-action px-6 py-3 text-center text-base font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                data-testid={actionTestId}
              >
                {resolvedActionLabel}
              </NavigationLink>
            </div>
          ) : null}
          <div className="mt-3">
            <Suspense fallback={<span aria-live="polite" className="inline-block h-11 w-40 rounded-full bg-[var(--paper)]" />}>
              <FocusQuizPopup
                brandOverride={brand}
                manualOnly
                actionLabel={actionError ? retryLabel : resolvedActionLabel}
                onStartFree={triggerEntryAction}
                triggerClassName="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-medium text-[var(--ink-2)] underline-offset-4 hover:text-[var(--ink)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
              />
            </Suspense>
          </div>
          {preview && (
            <figure className="mt-8 min-w-0" data-testid={previewTestId} aria-label="Sprint Room preview">
              {preview}
              {previewCaption && <figcaption className="mt-3 text-center text-xs leading-5 text-[var(--ink-3)]">{previewCaption}</figcaption>}
            </figure>
          )}
          <section className="mt-8 border-t border-[var(--border-light)] pt-5" aria-label="What to expect">
            <ul className="space-y-3">
              {content.explainers.map((item, index) => (
                <li key={`${contentKey}-${index}`} className="border-l-2 border-[var(--line)] pl-3 text-sm leading-5 text-[var(--ink-2)]">
                  {item}
                </li>
              ))}
            </ul>
          </section>
        </section>
        <PoweredByUpSprint className="pb-4" />
      </div>
    </main>
  );
}
