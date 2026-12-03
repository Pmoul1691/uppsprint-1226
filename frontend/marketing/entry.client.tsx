import { HydratedRouter } from "react-router/dom";
import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";

// Island uses its OWN hydrateRoot entry (the CRA app's global createRoot mount
// is left untouched). Hydrates the prerendered marketing HTML in place.
startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
