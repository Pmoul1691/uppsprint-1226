import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { todayHref, validPanel, validSheet } from '@/lib/todayNav';

/**
 * URL-backed state for one-screen Today: ?panel=, ?sheet= and ?room=.
 * Opening pushes a history entry so Back closes it; refresh keeps it open.
 */
export default function useTodayOverlay() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const panel = validPanel(params.get('panel'));
  const sheet = validSheet(params.get('sheet'));
  const room = params.get('room') || null;

  const go = useCallback((next, { replace = false } = {}) => {
    const search = new URLSearchParams(location.search);
    const target = {
      panel: 'panel' in next ? next.panel : validPanel(search.get('panel')),
      sheet: 'sheet' in next ? next.sheet : validSheet(search.get('sheet')),
    };
    const href = todayHref(target, location.search, location.pathname);
    if (`${location.pathname}${location.search}` === href) return;
    navigate(href, { replace, state: replace ? location.state : { todayOverlay: true } });
  }, [location.pathname, location.search, location.state, navigate]);

  // Closing goes Back when we opened it, so Back/forward stay natural.
  const closeWith = useCallback((key) => {
    if (location.state?.todayOverlay && window.history.length > 1) navigate(-1);
    else go({ [key]: null }, { replace: true });
  }, [go, location.state, navigate]);

  const setRoom = useCallback((key) => {
    const search = new URLSearchParams(location.search);
    if (key) search.set('room', key); else search.delete('room');
    const query = search.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`, { replace: true, state: location.state });
  }, [location.pathname, location.search, location.state, navigate]);

  return {
    panel,
    sheet,
    room,
    openPanel: (name) => go({ panel: name }),
    togglePanel: (name) => (panel === name ? closeWith('panel') : go({ panel: name })),
    closePanel: () => closeWith('panel'),
    openSheet: (name) => go({ sheet: name }),
    // Swap the open sheet or panel without stacking history (links inside a sheet).
    show: (target) => go(target, { replace: Boolean(sheet) }),
    closeSheet: () => closeWith('sheet'),
    setRoom,
  };
}
