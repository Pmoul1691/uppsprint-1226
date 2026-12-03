import { METHOD_EXPLAINER } from './methodExplainer';

// The method-explainer copy is a contract: verbatim, no em dashes, and the
// "Growth. Delivered. Daily." tagline is the close. This locks the strings so
// an auto-formatter or a stray edit cannot silently rewrite them.

describe('METHOD_EXPLAINER copy', () => {
  const allText = [
    METHOD_EXPLAINER.title,
    ...METHOD_EXPLAINER.paragraphs,
    METHOD_EXPLAINER.tagline,
  ].join('\n');

  it('matches the locked snapshot', () => {
    expect(METHOD_EXPLAINER).toMatchSnapshot();
  });

  it('closes on the exact tagline', () => {
    expect(METHOD_EXPLAINER.tagline).toBe('Growth. Delivered. Daily.');
  });

  it('opens on the exact title', () => {
    expect(METHOD_EXPLAINER.title).toBe('The idea everything is built on.');
  });

  it('carries the five body paragraphs', () => {
    expect(METHOD_EXPLAINER.paragraphs).toHaveLength(5);
    METHOD_EXPLAINER.paragraphs.forEach((p) => {
      expect(typeof p).toBe('string');
      expect(p.trim().length).toBeGreaterThan(0);
    });
  });

  it('contains no em dash or en dash', () => {
    expect(allText).not.toContain('\u2014'); // em dash compatibility assertion
    expect(allText).not.toContain('\u2013'); // en dash
  });

  it('names the ultradian idea and the 75/15 sprint', () => {
    expect(allText).toContain('ultradian rhythms');
    expect(allText).toContain('75 minutes');
    expect(allText).toContain('15 minutes');
  });
});
