import { lazy } from "react";

// Wrap React.lazy so that a failed dynamic-import (a "ChunkLoadError") triggers a
// one-time full page reload instead of crashing into the error boundary.
//
// Why: when we ship a new build, the freshly-served index.html references new
// content-hashed chunk filenames and the old ones are deleted. Any browser that
// still has the previous index.html (cached, or a tab left open across a deploy)
// will request a now-missing chunk and get a 404. A single reload pulls the new
// index.html + the chunks that actually exist, recovering the user transparently.
//
// Loop guard: we record the timestamp of the last auto-reload in sessionStorage
// and only reload again once a cooldown has elapsed. This is deliberately NOT
// cleared on a successful import, a chunk that fails *even in the fresh build*
// (e.g. an ad-blocker permanently blocking the "sentry" chunk URL) must not be
// able to loop: after one reload it falls through to the error boundary instead.
const RELOAD_TS_KEY = "ultradia-chunk-reload-ts";
const RELOAD_COOLDOWN_MS = 20000;

function isChunkLoadError(error) {
  if (!error) return false;
  if (error.name === "ChunkLoadError") return true;
  const message = String(error.message || "");
  return (
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Loading CSS chunk [\w-]+ failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /'text\/html' is not a valid JavaScript MIME type/i.test(message)
  );
}

function lastReloadAt() {
  try {
    return parseInt(window.sessionStorage.getItem(RELOAD_TS_KEY) || "0", 10) || 0;
  } catch {
    // sessionStorage can throw (private mode / blocked), treat as never reloaded.
    return 0;
  }
}

export function lazyWithRetry(importFn) {
  return lazy(async () => {
    try {
      return await importFn();
    } catch (error) {
      if (isChunkLoadError(error) && Date.now() - lastReloadAt() > RELOAD_COOLDOWN_MS) {
        try {
          window.sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now()));
        } catch {
          /* ignore */
        }
        window.location.reload();
        // Never resolve: keep the Suspense fallback up while the reload happens
        // so the user never sees a flash of the error boundary.
        return new Promise(() => {});
      }
      throw error;
    }
  });
}
