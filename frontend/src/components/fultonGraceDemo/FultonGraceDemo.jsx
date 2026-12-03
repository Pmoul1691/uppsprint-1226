import React from 'react';
import fultonGraceLogo from '@/assets/fulton-grace-focus-logo.png';
import './fultonGraceDemo.css';
import { PoweredByUpSprint } from '../PartnerAttribution';

const isDevelopment = process.env.NODE_ENV === 'development';

function openPreview(view) {
  if (!isDevelopment) return;
  window.location.assign(`/api/auth/dev-preview?workspace=fulton-grace&view=${view}`);
}

export default function FultonGraceDemo() {
  return (
    <main className="fg-entry">
      <div className="fg-entry-frame">
        <header className="fg-entry-header">
          <div className="fg-entry-logo">
            <img src={fultonGraceLogo} alt="Fulton Grace Focus" />
          </div>
          <span className="fg-entry-preview-label">Sample accounts · Development preview</span>
        </header>

        <section className="fg-entry-hero" aria-labelledby="fg-entry-title">
          <div className="fg-entry-copy">
            <p className="fg-entry-eyebrow">Fulton Grace Focus</p>
            <h1 id="fg-entry-title">Make room for the work that moves you forward.</h1>
            <p className="fg-entry-description">
              See how Fulton Grace agents can choose a clear Commitment, focus in a Sprint, and work alongside others in a Room. Leadership can review progress for the sample accounts in the same working UpSprint experience.
            </p>

            <div className="fg-entry-actions">
              <button
                type="button"
                className="fg-entry-primary"
                data-testid="fg-demo-enter"
                onClick={() => openPreview('agent')}
                disabled={!isDevelopment}
              >
                Enter as an agent
              </button>
              <button
                type="button"
                className="fg-entry-leadership"
                data-testid="fg-demo-leadership"
                onClick={() => openPreview('leadership')}
                disabled={!isDevelopment}
              >
                View as leadership
              </button>
            </div>
            {!isDevelopment && (
              <p className="fg-entry-production-note" role="status">
                Demo access is available in the development preview only. <a href="/auth">Sign in to UpSprint</a>
              </p>
            )}

            <details className="fg-entry-details">
              <summary>Details</summary>
              <p>
                The preview uses fictional sample accounts created for this walkthrough. Each view opens the existing UpSprint workspace and its real Sprint and Room workflow. This page does not create accounts, start work, or show live member activity.
              </p>
            </details>
          </div>

          <figure className="fg-entry-room">
            <div className="fg-entry-room-image">
              <img src="/room-preview-600.png" alt="Product preview of a shared Sprint Room with four work areas and Commitment lists" width="600" height="330" />
            </div>
            <figcaption>UpSprint Room · Product preview, not live activity</figcaption>
          </figure>
        </section>

        <footer className="fg-entry-footer">
          <span>Fulton Grace Focus</span>
            <PoweredByUpSprint className="text-xs text-[var(--text-light)]" />
        </footer>
      </div>
    </main>
  );
}
