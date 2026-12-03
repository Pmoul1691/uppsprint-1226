import { SITE_BRANDS, contrastRatio } from "../../lib/siteBrand";
import { roomThemeStyle } from "./roomTheme";

const asHex = (value) => value.toUpperCase();

describe("live room theme", () => {
  it.each(Object.keys(SITE_BRANDS))("keeps all %s text roles readable on every room surface", brandName => {
    const style = roomThemeStyle(SITE_BRANDS[brandName]);
    expect(style["--room-accent-rgb"]).toBe([1, 3, 5].map(offset =>
      parseInt(style["--room-accent"].slice(offset, offset + 2), 16)).join(" "));
    for (const foreground of ["--room-text", "--room-secondary", "--room-muted"]) {
      for (const background of ["--room-bg", "--room-panel", "--room-panel-raised", "--room-tile", "--room-accent-wash"]) {
        expect(contrastRatio(asHex(style[foreground]), asHex(style[background]))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it("uses Fulton Grace's requested deep navy without changing site identity", () => {
    const style = roomThemeStyle(SITE_BRANDS.fultongrace);
    expect(style["--room-bg"]).toBe("#032C66");
    expect(style["--room-avatar"]).toBe("#2364B4");
    expect(contrastRatio("#FFFFFF", asHex(style["--room-avatar"]))).toBeGreaterThanOrEqual(4.5);
    expect(SITE_BRANDS.fultongrace.displayName).toBe("Fulton Grace Focus");
    expect(SITE_BRANDS.fultongrace.logo).toBeTruthy();
    expect(SITE_BRANDS.fultongrace.accentColor).toBeTruthy();
  });

  it.each(["upsprint", "oneday", "soberfounders"])(
    "derives a dark room palette from the %s host accent",
    (brandName) => {
      const brand = SITE_BRANDS[brandName];
      const style = roomThemeStyle(brand);
      expect(style["--room-bg"]).not.toBe("#FFFFFF");
      expect(style["--room-accent"]).not.toBe(brand.accentColor);
      expect(contrastRatio(asHex(style["--room-text"]), asHex(style["--room-bg"]))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(asHex(style["--room-secondary"]), asHex(style["--room-bg"]))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(asHex(style["--room-accent-ink"]), asHex(style["--room-accent"]))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(asHex(style["--room-accent"]), asHex(style["--room-accent-wash"]))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(asHex("#C8F0E4"), asHex("#244E49"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#FFFFFF", asHex(style["--room-avatar"]))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("keeps light surfaces untouched outside the room root", () => {
    const css = require("fs").readFileSync(require.resolve("./roomTheme.css"), "utf8");
    expect(css).toContain(".sprint-room-theme {");
    expect(css).not.toMatch(/(?:^|\n)\s*html\s*\{/);
    expect(css).not.toMatch(/(?:^|\n)\s*body\s*\{/);
  });
});
