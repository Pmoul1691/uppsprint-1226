export const FULTON_GRACE_HOST = "fultongrace.upsprint.io";
export const FULTON_GRACE_DEV_HOST_KEY = "upsprint-dev-host-fultongrace";

const getSessionStorage = (options, browser) => {
  if (Object.prototype.hasOwnProperty.call(options, "storage")) return options.storage;
  try { return browser?.sessionStorage; } catch (_) { return null; }
};

export const isFultonGraceHost = (options = {}) => {
  const browser = typeof window !== "undefined" ? window : null;
  const hostname = options.hostname ?? browser?.location?.hostname;
  if (hostname === FULTON_GRACE_HOST) return true;

  const environment = options.environment ?? process.env.NODE_ENV;
  if (environment !== "development") return false;
  const search = options.search ?? browser?.location?.search ?? "";
  const storage = getSessionStorage(options, browser);
  if (new URLSearchParams(search).get("host") === "fultongrace") {
    try { storage?.setItem(FULTON_GRACE_DEV_HOST_KEY, "1"); } catch (_) {}
    return true;
  }
  try { return storage?.getItem(FULTON_GRACE_DEV_HOST_KEY) === "1"; } catch (_) { return false; }
};

export const isFultonGraceDevHostOverride = (options = {}) => {
  const browser = typeof window !== "undefined" ? window : null;
  const environment = options.environment ?? process.env.NODE_ENV;
  if (environment !== "development") return false;
  const search = options.search ?? browser?.location?.search ?? "";
  if (new URLSearchParams(search).get("host") === "fultongrace") return true;
  const storage = getSessionStorage(options, browser);
  try { return storage?.getItem(FULTON_GRACE_DEV_HOST_KEY) === "1"; } catch (_) { return false; }
};

const getMeta = (doc, selector, tagName, attributeName, attributeValue) => {
  let element = doc.head.querySelector(selector);
  if (!element) {
    element = doc.createElement(tagName);
    element.setAttribute(attributeName, attributeValue);
    doc.head.appendChild(element);
  }
  return element;
};

export const applyFultonGraceDocumentMetadata = (doc = document, origin = window.location.origin) => {
  const title = "Fulton Grace Focus";
  const description = "Fulton Grace Focus is a quiet focus workspace for Fulton Grace agents.";
  const icon = `${origin}/brands/fulton-grace-icon.png`;
  const socialImage = `${origin}/brands/fulton-grace-social.png`;
  doc.title = title;

  getMeta(doc, 'meta[name="description"]', "meta", "name", "description").content = description;
  getMeta(doc, 'meta[name="robots"]', "meta", "name", "robots").content = "noindex, nofollow";
  getMeta(doc, 'meta[name="theme-color"]', "meta", "name", "theme-color").content = "#043B87";
  getMeta(doc, 'meta[name="apple-mobile-web-app-title"]', "meta", "name", "apple-mobile-web-app-title").content = "Fulton Grace Focus";
  getMeta(doc, 'meta[name="application-name"]', "meta", "name", "application-name").content = "Fulton Grace Focus";
  getMeta(doc, 'meta[property="og:title"]', "meta", "property", "og:title").content = title;
  getMeta(doc, 'meta[property="og:description"]', "meta", "property", "og:description").content = description;
  getMeta(doc, 'meta[property="og:url"]', "meta", "property", "og:url").content = `${origin}/`;
  getMeta(doc, 'meta[property="og:image"]', "meta", "property", "og:image").content = socialImage;
  getMeta(doc, 'meta[property="og:image:alt"]', "meta", "property", "og:image:alt").content = "Fulton Grace Focus";
  getMeta(doc, 'meta[property="og:site_name"]', "meta", "property", "og:site_name").content = "Fulton Grace Focus";
  getMeta(doc, 'meta[name="twitter:title"]', "meta", "name", "twitter:title").content = title;
  getMeta(doc, 'meta[name="twitter:description"]', "meta", "name", "twitter:description").content = description;
  getMeta(doc, 'meta[name="twitter:url"]', "meta", "name", "twitter:url").content = `${origin}/`;
  getMeta(doc, 'meta[name="twitter:image"]', "meta", "name", "twitter:image").content = socialImage;
  getMeta(doc, 'meta[name="twitter:image:alt"]', "meta", "name", "twitter:image:alt").content = "Fulton Grace Focus";
  getMeta(doc, 'link[rel="canonical"]', "link", "rel", "canonical").href = `${origin}/`;
  getMeta(doc, 'link[rel="icon"]', "link", "rel", "icon").href = icon;
  getMeta(doc, 'link[rel="apple-touch-icon"]', "link", "rel", "apple-touch-icon").href = icon;
  getMeta(doc, 'link[rel="manifest"]', "link", "rel", "manifest").href = `${origin}/brands/fulton-grace-manifest.json`;
};

// Main-site tenant entry screens must not leave their name on normal UpSprint
// pages after navigation. Dedicated hosts continue using the full metadata above.
export const applyFultonGraceEntryName = (doc = document) => {
  const previousTitle = doc.title;
  doc.title = "Fulton Grace Focus";
  const entries = [
    ["property", "og:title", "Fulton Grace Focus"],
    ["property", "og:site_name", "Fulton Grace Focus"],
    ["name", "twitter:title", "Fulton Grace Focus"],
    ["property", "og:image", "https://fultongrace.upsprint.io/brands/fulton-grace-social.png"],
    ["name", "twitter:image", "https://fultongrace.upsprint.io/brands/fulton-grace-social.png"],
  ].map(([attribute, key, content]) => {
    const existing = doc.head.querySelector(`meta[${attribute}="${key}"]`);
    const previous = existing?.getAttribute("content");
    const element = getMeta(doc, `meta[${attribute}="${key}"]`, "meta", attribute, key);
    element.setAttribute("content", content);
    return { element, existed: Boolean(existing), previous };
  });
  return () => {
    doc.title = previousTitle;
    entries.forEach(({ element, existed, previous }) => {
      if (existed) element.setAttribute("content", previous ?? "");
      else element.remove();
    });
  };
};

export const fultonGraceGateDecision = (user, membershipStatus) => {
  if (!user) return "allow";
  if (membershipStatus === "loading" || membershipStatus === "idle") return "loading";
  if (membershipStatus === "error") return "error";
  return membershipStatus === "member" ? "allow" : "join";
};

export const isFultonGraceAuthHandoffPath = (pathname = "") =>
  pathname === "/auth/callback" || pathname.startsWith("/auth/magic/");

export const isFultonGraceProgramPath = (pathname = "") =>
  /^\/program\/fulton-grace\/?$/.test(pathname);

// Entry screens have no personal Sprint controls, including the short alias.
// Keep the narrower program-path helper for dedicated-host route authorization.
export const isFultonGraceEntryPath = (pathname = "", search = "") =>
  isFultonGraceProgramPath(pathname)
  || /^\/fulton-grace\/?$/i.test(pathname)
  || (pathname === "/join" && new URLSearchParams(search).get("program") === "fulton-grace");

export const fultonGraceRootDecision = (authLoading, user, membershipStatus) => {
  if (authLoading) return "loading";
  if (!user) return "program";
  if (membershipStatus === "loading" || membershipStatus === "idle") return "loading";
  if (membershipStatus === "error") return "error";
  return membershipStatus === "member" ? "app" : "join";
};
