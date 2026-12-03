import { useEffect, useState } from 'react';

// Bridge to public/install-app.js, which the server adds to every site's
// <head>. Returns null until that script has loaded, and once installed.
const readState = () => {
  try { return window.upsprintInstall?.state?.() || null; } catch { return null; }
};

export function useAppInstall() {
  const [state, setState] = useState(readState);
  useEffect(() => {
    const update = () => setState(readState());
    window.addEventListener('upsprint-install-change', update);
    update();
    return () => window.removeEventListener('upsprint-install-change', update);
  }, []);
  if (!state?.ready || state.installed) return null;
  return { name: state.name, install: () => window.upsprintInstall?.install?.() };
}
