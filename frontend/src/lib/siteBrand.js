import oneDayLogo from '@/assets/oneday-logo.svg';
import { isFultonGraceHost } from './fultonGraceHost';

// Presentation identity only. Membership, routing and access never read this map.
const rawBrands = {
  upsprint: { displayName: 'UpSprint', logo: '/logo.svg', accentColor: '#AE4F56' },
  oneday: { displayName: 'OneDay', logo: oneDayLogo, accentColor: '#BD625F' },
  soberfounders: { displayName: 'Sober Founders', logo: '/brands/sober-founders.png', accentColor: '#0F8A5F' },
  fultongrace: { displayName: 'Fulton Grace Focus', logo: '/brands/fulton-grace-focus-logo.png', accentColor: '#043B87' },
};

const validHex = (value) => /^#[0-9a-f]{6}$/i.test(value || '');
const channels = (hex) => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
const hexColor = (rgb) => `#${rgb.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const luminance = (hex) => channels(hex).map((value) => {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);

export const contrastRatio = (first, second) => {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

export function readableAccent(input, foreground = '#FFFFFF', lighten = false) {
  const color = validHex(input) ? input.toUpperCase() : '#AE4F56';
  const rgb = channels(color);
  for (let percent = 0; percent <= 100; percent += 1) {
    const amount = percent / 100;
    const adjusted = hexColor(rgb.map((value) => lighten
      ? value + (255 - value) * amount : value * (1 - amount)));
    if (contrastRatio(adjusted, foreground) >= 4.5) return adjusted;
  }
  return lighten ? '#FFFFFF' : '#000000';
}

export const SITE_BRANDS = Object.freeze(Object.fromEntries(
  Object.entries(rawBrands).map(([key, brand]) => [
    key, Object.freeze({ ...brand, accentColor: readableAccent(brand.accentColor) }),
  ]),
));

export function resolveSiteBrand(options = {}) {
  const browser = typeof window === 'undefined' ? null : window;
  const hostname = (options.hostname ?? browser?.location?.hostname ?? '').toLowerCase();
  if (isFultonGraceHost({ ...options, hostname })) return SITE_BRANDS.fultongrace;
  if (hostname === 'oneday.upsprint.io') return SITE_BRANDS.oneday;
  if (hostname === 'soberfounders.upsprint.io') return SITE_BRANDS.soberfounders;
  return SITE_BRANDS.upsprint;
}

export function brandForOrganization(organization, fallback = SITE_BRANDS.upsprint) {
  if (!organization) return fallback;
  if (organization.slug === 'fulton-grace') return SITE_BRANDS.fultongrace;
  const known = {
    'fulton-grace': SITE_BRANDS.fultongrace,
    'sober-founders': SITE_BRANDS.soberfounders,
    oneday: SITE_BRANDS.oneday,
  }[organization.slug];
  // A dedicated site's identity must not change when its member has other seats.
  if (fallback !== SITE_BRANDS.upsprint) return fallback;
  const base = known || fallback;
  return {
    displayName: known?.displayName || organization.name || base.displayName,
    logo: organization.logo_url || base.logo,
    accentColor: readableAccent(validHex(organization.primary_color)
      ? organization.primary_color : base.accentColor),
  };
}

const toHsl = (hex) => {
  const [r, g, b] = channels(hex).map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  const hue = delta === 0 ? 0 : max === r
    ? 60 * (((g - b) / delta + 6) % 6)
    : max === g ? 60 * ((b - r) / delta + 2) : 60 * ((r - g) / delta + 4);
  return `${hue.toFixed(2)} ${(saturation * 100).toFixed(2)}% ${(lightness * 100).toFixed(2)}%`;
};

export function siteBrandStyle(brand = SITE_BRANDS.upsprint, dark = false) {
  const original = readableAccent(brand.accentColor);
  const accent = dark
    ? original === '#AE4F56' ? '#E07A80' : readableAccent(original, '#121215', true)
    : original;
  const rgb = channels(accent);
  const hover = dark
    ? hexColor(rgb.map((value) => value + (255 - value) * 0.12))
    : hexColor(rgb.map((value, index) => value * [143 / 174, 65 / 79, 72 / 86][index]));
  const wash = dark
    ? hexColor(rgb.map((value, index) => value * 0.14 + [18, 18, 21][index] * 0.86))
    : hexColor(rgb.map((value, index) => 255 - (255 - value) * [9 / 81, 19 / 176, 18 / 169][index]));
  const foreground = dark ? '#121215' : '#FFFFFF';
  return {
    '--site-accent': accent,
    '--site-accent-hover': hover,
    '--site-accent-wash': wash,
    '--site-accent-wash-rgb': channels(wash).join(' '),
    '--site-accent-rgb': rgb.join(' '),
    '--site-accent-hover-rgb': channels(hover).join(' '),
    '--site-on-accent': foreground,
    '--site-on-accent-rgb': channels(foreground).join(' '),
    '--site-accent-hsl': toHsl(accent),
    '--site-on-accent-hsl': toHsl(foreground),
    '--app-action': accent,
    '--app-action-hover': hover,
    '--app-action-dim': wash,
    '--app-action-rgb': rgb.join(' '),
    '--app-action-hover-rgb': channels(hover).join(' '),
    '--app-on-action': foreground,
    '--app-on-action-rgb': channels(foreground).join(' '),
    '--accent': accent,
    '--accent-hover': hover,
    '--accent-dim': wash,
    '--accent-rgb': rgb.join(' '),
    '--workspace-primary': accent,
    '--brand-word': accent,
    '--primary': toHsl(accent),
    '--primary-foreground': toHsl(foreground),
    '--ring': toHsl(accent),
  };
}
