import fs from 'fs';
import path from 'path';

const theme = require('../../tailwind.config').theme.extend;
const source = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8');

test('the live Room check-in panel uses the shared palette and controls', () => {
  const room = source('../components/focus/Stage1Today.jsx').split('const panelClass =')[1];
  expect(room).toBeTruthy();
  expect(room).not.toMatch(/#(?:E8B04B|292a2d|202124|f28b82)/i);
  expect(room).toContain('Stage1Button');
  expect(room).toContain('InlineError');
});

test('the shared type scale keeps the approved timer and body sizes', () => {
  expect(theme.fontSize.timer).toEqual(['4.5rem', { lineHeight: '4.5rem', fontWeight: '500' }]);
  expect(theme.fontSize['body-default']).toEqual(['1rem', { lineHeight: '1.5rem', fontWeight: '400' }]);
  const css = source('../index.css');
  expect(css).toContain("--font-heading: 'Inter Tight', sans-serif;");
  expect(css).toContain("--font-body: 'Inter', sans-serif;");
  expect(css).not.toMatch(/Manrope|DM Sans/);
});

test('legacy neutral utilities no longer resolve to the Material palette', () => {
  expect(theme.colors.neutral[900]).toBe('#0B0B12');
  expect(theme.colors.neutral[200]).toBe('#E7E5E0');
  expect(theme.colors.neutral[100]).toBe('#F7F6F3');
  expect(Object.values(theme.colors.neutral).join(' ')).not.toMatch(/#202124|#3c4043|#dadce0|#f1f3f4/i);
});

test('decorative loops are retired and floating surfaces share one shadow', () => {
  expect(theme.animation.pulse).toBe('none');
  expect(theme.animation.ping).toBe('none');
  expect(theme.animation.shimmer).toBe('none');
  expect(theme.boxShadow.sm).toBe('none');
  for (const size of ['md', 'lg', 'xl', '2xl', 'sheet']) {
    expect(theme.boxShadow[size]).toBe('var(--shadow-sheet)');
  }
});

test('Today gets its visible brand from the shared setting, not hostname branches', () => {
  const today = source('../components/focus/TodayWorkspace.jsx');
  expect(today).toContain('useSiteBrand()');
  expect(today).not.toMatch(/location\.hostname|isFultonGraceHost|isSoberFoundersHost/);
  expect(today).toContain("aria-label=\"Today's Commitments\"");
  expect(today).toContain('Add a Commitment and press Enter');
});
