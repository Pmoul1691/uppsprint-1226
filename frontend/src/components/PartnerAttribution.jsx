import React, { useEffect, useState } from "react";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

export function PoweredByUpSprint({ className = "", testId = "powered-by-upsprint" }) {
  return (
    <span className={`inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] ${className}`} style={{ fontSize: "0.75rem" }} data-testid={testId} aria-label="Powered by UpSprint.io">
      <span>Powered by{" "}</span>
      <a
        href="https://upsprint.io"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="UpSprint.io, opens in a new tab"
        className="rounded-sm underline decoration-current/40 underline-offset-2 hover:decoration-current focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        UpSprint.io
      </a>
    </span>
  );
}

// Covers public routes outside the signed-in app, boot/loading states and the
// error boundary. It sits in the page flow after everything else, so it takes
// its own space and never covers content. The standard signed-in shell uses
// one common footer placement, and any other rendered attribution on the
// screen wins, so it is never doubled.
const hasRenderedAttribution = () => Array.from(document.querySelectorAll('[data-testid="powered-by-upsprint"]'))
  .filter(element => !element.closest('[data-testid="partner-host-attribution"]'))
  .some(element => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });

export function PartnerHostAttribution() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const update = () => {
      const partnerHost = isFultonGraceHost()
        || ["oneday.upsprint.io", "soberfounders.upsprint.io"].includes(window.location.hostname);
      setVisible(partnerHost && !document.querySelector("[data-signed-in-app]") && !hasRenderedAttribution());
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);
  if (!visible) return null;
  return <footer data-testid="partner-host-attribution" className="flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-4">
    <PoweredByUpSprint />
  </footer>;
}
