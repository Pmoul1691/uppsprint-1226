import { useEffect } from 'react';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';

const canonicalizeBrand = (value) =>
  typeof value === 'string'
    ? value.replace(/\bUpsprint(?:\.io)*\b/gi, 'UpSprint.io')
    : value;

const MetaDescription = ({
  description,
  title,
  url,
  noSuffix = false,
  canonicalUrl,
  image,
  ogType = 'website',
  publishedTime,
  modifiedTime,
}) => {
  const fultonGraceHost = isFultonGraceHost();
  const canonicalTitle = canonicalizeBrand(title);
  const fullTitle = fultonGraceHost
    ? 'Fulton Grace Focus'
    : canonicalTitle
    ? noSuffix
      ? canonicalTitle
      : `${canonicalTitle} | UpSprint.io`
    : 'UpSprint.io';

  useEffect(() => {
    // Title
    document.title = fullTitle;

    // Helper to set or create a meta tag
    const setMeta = (attr, key, content) => {
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    // Helper to set or create a link tag
    const setLink = (rel, href) => {
      let el = document.querySelector(`link[rel="${rel}"]`);
      if (!el) {
        el = document.createElement('link');
        el.setAttribute('rel', rel);
        document.head.appendChild(el);
      }
      el.setAttribute('href', href);
    };

    const resolvedDescription = fultonGraceHost
      ? 'Fulton Grace Focus is a quiet focus workspace for Fulton Grace agents.'
      : description;
    setMeta('name', 'description', resolvedDescription);
    setMeta('property', 'og:title', fullTitle);
    setMeta('property', 'og:description', resolvedDescription);
    const resolvedUrl = fultonGraceHost
      ? `${window.location.origin}${window.location.pathname}`
      : canonicalUrl || `https://upsprint.io${url}`;
    setMeta('property', 'og:url', resolvedUrl);
    setMeta('property', 'og:type', ogType);
    if (fultonGraceHost) {
      setMeta('property', 'og:image', `${window.location.origin}/brands/fulton-grace-social.png`);
      setMeta('property', 'og:site_name', 'Fulton Grace Focus');
    }
    else if (image) setMeta('property', 'og:image', image);
    if (publishedTime) setMeta('property', 'article:published_time', publishedTime);
    if (modifiedTime) setMeta('property', 'article:modified_time', modifiedTime);
    setLink('canonical', resolvedUrl);
  }, [fullTitle, fultonGraceHost, description, url, canonicalUrl, image, ogType, publishedTime, modifiedTime]);

  return null;
};

export default MetaDescription;
