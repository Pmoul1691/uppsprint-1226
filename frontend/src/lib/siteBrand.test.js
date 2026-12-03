import {
  SITE_BRANDS, resolveSiteBrand, brandForOrganization, contrastRatio, readableAccent, siteBrandStyle,
} from './siteBrand';

test('every brand has exactly the three presentation values', () => {
  Object.values(SITE_BRANDS).forEach((brand) => {
    expect(Object.keys(brand).sort()).toEqual(['accentColor', 'displayName', 'logo']);
    expect(brand.displayName).toBeTruthy();
    expect(brand.logo).toBeTruthy();
    expect(contrastRatio(brand.accentColor, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
  expect(SITE_BRANDS.fultongrace.displayName).toBe('Fulton Grace Focus');
  expect(SITE_BRANDS.fultongrace.accentColor).toBe('#043B87');
});

test.each([
  ['upsprint.io', 'upsprint'],
  ['oneday.upsprint.io', 'oneday'],
  ['soberfounders.upsprint.io', 'soberfounders'],
  ['fultongrace.upsprint.io', 'fultongrace'],
  ['fultongrace.upsprint.io.attacker.example', 'upsprint'],
])('resolves exact host %s centrally', (hostname, key) => {
  expect(resolveSiteBrand({ hostname, environment: 'production', search: '?host=fultongrace' }))
    .toBe(SITE_BRANDS[key]);
});

test('reuses the established development-only Fulton Grace override', () => {
  expect(resolveSiteBrand({
    hostname: 'localhost', environment: 'development', search: '?host=fultongrace', storage: null,
  })).toBe(SITE_BRANDS.fultongrace);
});

test('default hover and wash match the supplied design exactly', () => {
  expect(siteBrandStyle(SITE_BRANDS.upsprint)).toMatchObject({
    '--site-accent': '#AE4F56',
    '--site-accent-hover': '#8F4148',
    '--site-accent-wash': '#F6ECED',
    '--app-on-action': '#FFFFFF',
  });
});

test('all dark action and hover colors contrast with their button text', () => {
  Object.values(SITE_BRANDS).forEach((brand) => {
    const style = siteBrandStyle(brand, true);
    expect(contrastRatio(style['--site-accent'], style['--site-on-accent'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(style['--site-accent-hover'], style['--site-on-accent'])).toBeGreaterThanOrEqual(4.5);
  });
  expect(siteBrandStyle(SITE_BRANDS.upsprint, true)['--site-accent']).toBe('#E07A80');
});

test('light action hover colors retain white text contrast', () => {
  Object.values(SITE_BRANDS).forEach((brand) => {
    const style = siteBrandStyle(brand);
    expect(contrastRatio(style['--site-accent-hover'], '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});

test('unreadable accents are darkened and invalid accents do not become CSS', () => {
  expect(contrastRatio(readableAccent('#FFFFFF'), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  expect(readableAccent('url(evil)')).toBe('#AE4F56');
});

test('organization branding cannot override a dedicated host or carry permissions', () => {
  const org = { name: 'Other', logo_url: '/other.svg', primary_color: '#778899', is_admin: true };
  expect(brandForOrganization(org, SITE_BRANDS.fultongrace)).toBe(SITE_BRANDS.fultongrace);
  const branded = brandForOrganization(org);
  expect(Object.keys(branded).sort()).toEqual(['accentColor', 'displayName', 'logo']);
  expect(contrastRatio(branded.accentColor, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  expect(brandForOrganization({ slug: 'fulton-grace', name: 'Fulton Grace' }).displayName)
    .toBe('Fulton Grace Focus');
});

test('branding does not supply recovery, neutral, warning or error theme overrides', () => {
  const keys = Object.keys(siteBrandStyle(SITE_BRANDS.fultongrace));
  expect(keys.some((key) => /recovery|warning|error|surface|canvas|ink/.test(key))).toBe(false);
});
