import { resolveSiteBrand } from "../../lib/siteBrand";
import "./roomTheme.css";

const hexChannels = (hex) =>
  [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));

const brandHue = (hex) => {
  const [r, g, b] = hexChannels(hex).map((value) => value / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (!delta) return 215;
  if (max === r) return 60 * (((g - b) / delta + 6) % 6);
  if (max === g) return 60 * ((b - r) / delta + 2);
  return 60 * ((r - g) / delta + 4);
};

const hslHex = (hue, saturation, lightness) => {
  const h = ((hue % 360) + 360) % 360 / 360;
  const s = saturation / 100;
  const l = lightness / 100;
  const hueToRgb = (p, q, t) => {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const rgb = s === 0 ? [l, l, l] : [
    hueToRgb(p, q, h + 1 / 3),
    hueToRgb(p, q, h),
    hueToRgb(p, q, h - 1 / 3),
  ];
  return `#${rgb.map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
};

export const roomThemeStyle = (brand = resolveSiteBrand()) => {
  const isFultonGrace = brand.displayName === "Fulton Grace Focus";
  const hue = brandHue(brand.accentColor);
  const bg = isFultonGrace ? "#032C66" : hslHex(hue, 48, 14);
  const panel = isFultonGrace ? "#0B3977" : hslHex(hue, 43, 20);
  const panelRaised = isFultonGrace ? "#124783" : hslHex(hue, 40, 25);
  const tile = isFultonGrace ? "#194F8C" : hslHex(hue, 39, 29);
  const accent = isFultonGrace ? "#8FC2FF" : hslHex(hue, 90, 78);
  const accentHover = isFultonGrace ? "#ACD1FF" : hslHex(hue, 95, 85);
  const accentInk = isFultonGrace ? "#052B5D" : hslHex(hue, 50, 16);
  const accentWash = isFultonGrace ? "#183F70" : hslHex(hue, 36, 30);
  return {
    "--room-bg": bg,
    "--room-panel": panel,
    "--room-panel-raised": panelRaised,
    "--room-tile": tile,
    "--room-line": isFultonGrace ? "#365C88" : hslHex(hue, 24, 43),
    "--room-text": "#F8FBFF",
    "--room-secondary": "#D5E2F1",
    "--room-muted": "#CFDCEC",
    "--room-avatar": isFultonGrace ? "#2364B4" : hslHex(hue, 52, 34),
    "--room-accent": accent,
    "--room-accent-hover": accentHover,
    "--room-accent-ink": accentInk,
    "--room-accent-rgb": hexChannels(accent).join(" "),
    "--room-accent-hover-rgb": hexChannels(accentHover).join(" "),
    "--room-accent-ink-rgb": hexChannels(accentInk).join(" "),
    "--room-accent-wash": accentWash,
    "--room-accent-wash-rgb": hexChannels(accentWash).join(" "),
    "--room-recovery": "#8FD5C1",
    "--room-danger": "#FFD0CC",
    "--room-danger-wash": "#543B49",
  };
};

export const roomThemeProps = () => ({
  className: "sprint-room-theme",
  style: roomThemeStyle(),
});

// Sonner renders outside the room subtree. Carry only room-owned feedback's
// visual tokens with it; global notifications and DND behavior stay unchanged.
export const roomToastOptions = () => ({
  className: "sprint-room-theme",
  style: {
    ...roomThemeStyle(),
    background: "var(--room-panel)",
    color: "var(--room-text)",
    borderColor: "var(--room-line)",
  },
  actionButtonStyle: {
    background: "var(--room-accent)", color: "var(--room-accent-ink)",
    minWidth: 44, minHeight: 44,
  },
  cancelButtonStyle: {
    background: "var(--room-panel-raised)", color: "var(--room-text)",
    minWidth: 44, minHeight: 44,
  },
});

export default roomThemeStyle;
