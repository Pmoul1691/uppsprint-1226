import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SiteBrandProvider, useSiteBrand, useSiteTheme } from './SiteBrandContext';
import { SITE_BRANDS } from '@/lib/siteBrand';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('changing theme and brand preserves children and restores document tokens on unmount', () => {
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  let mounts = 0;
  function Member({ dark }) {
    const brand = useSiteBrand();
    useSiteTheme(dark);
    React.useEffect(() => { mounts += 1; }, []);
    return <span>{brand.displayName}</span>;
  }
  act(() => root.render(<SiteBrandProvider brand={SITE_BRANDS.upsprint}><Member dark={false} /></SiteBrandProvider>));
  expect(document.documentElement.style.getPropertyValue('--site-accent')).toBe('#AE4F56');
  act(() => root.render(<SiteBrandProvider brand={SITE_BRANDS.fultongrace}><Member dark /></SiteBrandProvider>));
  expect(node.textContent).toBe('Fulton Grace Focus');
  expect(document.documentElement.getAttribute('data-site-theme')).toBe('dark');
  expect(mounts).toBe(1);
  act(() => root.unmount());
  expect(document.documentElement.hasAttribute('data-site-theme')).toBe(false);
  expect(document.documentElement.style.getPropertyValue('--site-accent')).toBe('');
  node.remove();
});

test('workspace ownership keeps portals branded regardless of parent effect order', () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  function Workspace({ visible, dark }) {
    useSiteTheme(dark, SITE_BRANDS.fultongrace, 10);
    return visible ? <span>Workspace</span> : null;
  }
  function Shell({ workspace, dark }) {
    useSiteTheme(dark);
    return workspace ? <Workspace visible dark={dark} /> : <span>Personal</span>;
  }
  act(() => root.render(<SiteBrandProvider brand={SITE_BRANDS.upsprint}><Shell workspace dark={false} /></SiteBrandProvider>));
  expect(document.documentElement.style.getPropertyValue('--site-accent')).toBe('#043B87');
  act(() => root.render(<SiteBrandProvider brand={SITE_BRANDS.upsprint}><Shell workspace dark /></SiteBrandProvider>));
  expect(document.documentElement.getAttribute('data-site-theme')).toBe('dark');
  expect(document.documentElement.style.getPropertyValue('--site-accent')).not.toBe('#E07A80');
  act(() => root.render(<SiteBrandProvider brand={SITE_BRANDS.upsprint}><Shell workspace={false} dark={false} /></SiteBrandProvider>));
  expect(document.documentElement.style.getPropertyValue('--site-accent')).toBe('#AE4F56');
  act(() => root.unmount());
  expect(document.documentElement.style.getPropertyValue('--site-accent')).toBe('');
});
