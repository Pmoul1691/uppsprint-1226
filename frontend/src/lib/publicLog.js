// Shared helpers for the opt-in public work log (/log/:handle).

export const PUBLIC_LOG_SETTINGS_PATH = '/profile#work-in-public';
export const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const RESERVED = new Set([
  'about', 'account', 'admin', 'administrator', 'api', 'app', 'auth', 'billing',
  'blog', 'circles', 'community', 'dashboard', 'help', 'home', 'log', 'login',
  'logout', 'me', 'null', 'official', 'pricing', 'privacy', 'profile', 'public',
  'root', 'settings', 'signup', 'staff', 'support', 'system', 'team', 'terms',
  'ultradia', 'undefined', 'upsprint', 'www',
]);

export function normalizeHandle(value) {
  return String(value || '').trim().toLowerCase();
}

// Mirrors backend/routes/public_log.py validate_handle; the server stays the
// source of truth (it also checks uniqueness).
export function handleError(value) {
  const handle = normalizeHandle(value);
  if (handle.length < 3 || handle.length > 30) return 'Use 3–30 characters.';
  if (!HANDLE_PATTERN.test(handle)) {
    return 'Use lowercase letters, numbers and hyphens, starting and ending with a letter or number.';
  }
  if (handle.includes('--')) return 'Use single hyphens only.';
  if (RESERVED.has(handle)) return 'That handle is reserved. Try another.';
  return '';
}

export function publicLogUrl(handle, origin) {
  const base = (origin || (typeof window !== 'undefined' ? window.location.origin : '') || 'https://upsprint.io')
    .replace(/\/+$/, '');
  return `${base}/log/${encodeURIComponent(normalizeHandle(handle))}`;
}

export function linkedInShareUrl(url) {
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
}

export function xShareUrl(url, text) {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}

export function publicLogShareText(streak) {
  const days = Number(streak) || 0;
  return days > 0
    ? `I'm working in public on UpSprint. ${days}-day Sprint streak so far. Follow along:`
    : "I'm working in public on UpSprint, one Sprint at a time. Follow along:";
}

export function openShareWindow(url) {
  if (typeof window === 'undefined') return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
