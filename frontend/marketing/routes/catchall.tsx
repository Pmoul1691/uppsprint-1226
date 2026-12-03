import { useEffect } from "react";

// Catch-all for the marketing island's client-side router. The island only
// knows the public marketing routes; any in-app navigation to a path it does
// NOT own (e.g. /auth, /app, /rooms, /auth?mode=signup from a CTA) lands here.
// We hand off to the CRA app with a real full-page load so the authenticated
// app, not the static island, serves it. This never fires on initial load
// because FastAPI only serves island HTML for routes the island owns; it only
// runs after an SPA navigation within an already-loaded marketing page.
export default function CatchAll() {
  useEffect(() => {
    window.location.replace(
      window.location.pathname + window.location.search + window.location.hash,
    );
  }, []);
  return null;
}
