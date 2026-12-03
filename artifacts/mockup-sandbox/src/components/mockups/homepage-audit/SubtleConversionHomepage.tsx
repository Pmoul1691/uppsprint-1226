import "./_group.css";
import { CurrentHomepage } from "./CurrentHomepage";

/**
 * A restrained conversion pass on the existing homepage:
 * the original hero and CTA remain intact, with only the vertical rhythm
 * tightened so the existing action is visible in the opening viewport.
 */
export function SubtleConversionHomepage() {
  return (
    <>
      <style>{`
        .subtle-conversion-homepage .homepage-audit > main > section:first-child {
          padding-bottom: 2.25rem;
        }

        /* Preserve the approved UpSprint.io coral logo mark in the conversion study. */
        .subtle-conversion-homepage .homepage-audit header > div > a > svg {
          color: var(--accent);
        }

        .subtle-conversion-homepage .homepage-audit > main > section:nth-child(2) {
          padding-bottom: 2rem;
          padding-top: 2rem;
        }

        @media (min-width: 640px) {
          .subtle-conversion-homepage .homepage-audit > main > section:first-child {
            padding-bottom: 3rem;
          }

          .subtle-conversion-homepage .homepage-audit > main > section:nth-child(2) {
            padding-bottom: 2.5rem;
            padding-top: 2.5rem;
          }
        }
      `}</style>
      <div className="subtle-conversion-homepage min-h-screen">
        <CurrentHomepage />
      </div>
    </>
  );
}