// Blog card/article metadata conventions (brand system):
// - one byline convention: "Pete Moulton" everywhere
// - lowercase hyphenated tags ("DeepWork" -> "deep-work"), max four per post
// The backend normalizes on create/read too; these helpers cover any legacy
// db.posts rows that predate the convention, at display time.

export function normalizeAuthor(name) {
  const n = String(name || '').trim();
  if (!n || n.toLowerCase() === 'pete' || n.toLowerCase() === 'pete moulton') return 'Pete Moulton';
  return n;
}

export function normalizeTags(tags) {
  const raw = Array.isArray(tags) ? tags : [];
  const out = [];
  for (const t of raw) {
    const norm = String(t || '')
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[\s_]+/g, '-')
      .toLowerCase()
      .replace(/^-+|-+$/g, '');
    if (norm && !out.includes(norm)) out.push(norm);
  }
  return out.slice(0, 4);
}
