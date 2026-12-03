// Renders a single JSON-LD structured-data block. Works identically in the CRA
// app and in the prerendered marketing island (the <script> is emitted into the
// static HTML at build time, so crawlers and AI engines see it without running
// JS). Use for PER-ROUTE schema (BreadcrumbList, Article, FAQPage on pages that
// have matching visible content); the site-wide schema lives in the page shells.
export default function JsonLd({ data }) {
  if (!data) return null;
  // Escape <, >, & so a string value containing "</script>" cannot break out of
  // the script element (XSS hardening). The output stays valid JSON.
  const json = JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
