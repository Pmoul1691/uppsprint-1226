import { createContext, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { resolveSiteBrand, siteBrandStyle } from '@/lib/siteBrand';

const SiteBrandContext = createContext(null);
const documentThemes = new Map();
let originalDocumentTheme = null;

function paintDocumentTheme() {
  const root = document.documentElement;
  const active = [...documentThemes.values()].sort((a, b) => b.priority - a.priority)[0];
  if (active) {
    root.setAttribute('data-site-theme', active.dark ? 'dark' : 'light');
    Object.entries(active.style).forEach(([key, value]) => root.style.setProperty(key, value));
  } else if (originalDocumentTheme) {
    Object.entries(originalDocumentTheme.style).forEach(([key, value]) => {
      if (value) root.style.setProperty(key, value);
      else root.style.removeProperty(key);
    });
    if (originalDocumentTheme.theme) root.setAttribute('data-site-theme', originalDocumentTheme.theme);
    else root.removeAttribute('data-site-theme');
    originalDocumentTheme = null;
  }
}

export function SiteBrandProvider({ brand, children }) {
  const value = useMemo(() => brand || resolveSiteBrand(), [brand]);
  return <SiteBrandContext.Provider value={value}>{children}</SiteBrandContext.Provider>;
}

export const useSiteBrand = () => useContext(SiteBrandContext) || resolveSiteBrand();

// Set document tokens so menus, dialogs and LiveKit portals share the same brand.
// No wrapper keys or component remounts: active Sprint state stays where it is.
export function useSiteTheme(dark, overrideBrand, priority = 0) {
  const inheritedBrand = useSiteBrand();
  const brand = overrideBrand || inheritedBrand;
  const owner = useRef(Symbol('site-theme'));
  useLayoutEffect(() => {
    const root = document.documentElement;
    const style = siteBrandStyle(brand, dark);
    if (!originalDocumentTheme) {
      originalDocumentTheme = {
        style: Object.fromEntries(Object.keys(style).map((key) => [key, root.style.getPropertyValue(key)])),
        theme: root.getAttribute('data-site-theme'),
      };
    }
    const key = owner.current;
    documentThemes.set(key, { style, dark, priority });
    paintDocumentTheme();
    return () => {
      documentThemes.delete(key);
      paintDocumentTheme();
    };
  }, [brand, dark, priority]);
}
