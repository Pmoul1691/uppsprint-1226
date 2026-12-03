import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from "react-router";
import "@/index.css";

const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap";

// Pre-paint redirect. The home route ("/") is prerendered as the ANONYMOUS
// marketing landing page. A logged-in visitor (JWT in localStorage) is bounced
// to the CRA app (/app) BEFORE the body paints, so they never see a flash of
// marketing. Gated on pathname === "/" so every other marketing page stays
// viewable by everyone. /app is served by the CRA SPA, not the island; if the
// token is stale the CRA app clears it and shows the auth page, no redirect
// loop back to "/".
const AUTH_REDIRECT = `(function(){try{if(window.location.pathname==="/"&&window.localStorage.getItem("ultradia-token")){window.location.replace("/app");}}catch(e){}})();`;


// Analytics, deferred to after load (mirrors the CRA shell): Microsoft Clarity
// + Google gtag in <head>, PostHog at end of <body>.
const CLARITY = `window.addEventListener("load",function(){setTimeout(function(){(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","w1uj8tpgcv");},3000);});`;

const GTAG = `window.addEventListener("load",function(){setTimeout(function(){var gs=document.createElement("script");gs.async=true;gs.src="https://www.googletagmanager.com/gtag/js?id=G-VFECBC6JKF";document.head.appendChild(gs);window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag("js",new Date());gtag("config","G-VFECBC6JKF");},2000);});`;

const POSTHOG = `window.addEventListener("load",function(){setTimeout(function(){!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture identify".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);posthog.init("phc_xAvL2Iq4tFmANRE7kzbKwaSqp1HJjN7x48s3vr0CMjs",{api_host:"https://us.i.posthog.com",person_profiles:"identified_only",session_recording:{recordCrossOriginIframes:true,capturePerformance:false}});},4000);});`;

// Stable entity graph for every prerendered marketing page. The CRA-shell
// fallback mirrors these entities but limits its product entry to / and /pricing.
const SITE_URL = "https://upsprint.io";
const WEBSITE_ID = `${SITE_URL}/#website`;
const ORGANIZATION_ID = `${SITE_URL}/#organization`;
const FOUNDER_ID = `${SITE_URL}/#pete-moulton`;
const SOFTWARE_ID = `${SITE_URL}/#softwareapplication`;
const SCHEMA_LOGO_URL = `${SITE_URL}/upsprint-logo-red-dots.svg`;

function buildSchemaEntities(includeSoftware: boolean) {
  const graph = [
    {
      "@type": "WebSite",
      "@id": WEBSITE_ID,
      name: "UpSprint.io",
      url: SITE_URL,
      publisher: { "@id": ORGANIZATION_ID },
    },
    {
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: "UpSprint.io",
      url: SITE_URL,
      logo: SCHEMA_LOGO_URL,
      description:
        "Live virtual coworking rooms built on 90-minute ultradian cycles for focus and execution.",
      founder: { "@id": FOUNDER_ID },
    },
    {
      "@type": "Person",
      "@id": FOUNDER_ID,
      name: "Pete Moulton",
      worksFor: { "@id": ORGANIZATION_ID },
    },
  ];

  if (includeSoftware) {
    graph.push({
      "@type": "SoftwareApplication",
      "@id": SOFTWARE_ID,
      name: "UpSprint.io",
      url: SITE_URL,
      description:
        "Live virtual coworking rooms built on 90-minute ultradian cycles for focus and execution.",
      applicationCategory: "ProductivityApplication",
      operatingSystem: "Web",
      provider: { "@id": ORGANIZATION_ID },
      creator: { "@id": FOUNDER_ID },
      isPartOf: { "@id": WEBSITE_ID },
      offers: [
         { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", description: "Up to 3 new Commitments per day, personal timer, and unfinished Commitments carry over. No coworking Rooms, AI coach, integrations, or Results." },
         { "@type": "Offer", name: "Pro Monthly", price: "29", priceCurrency: "USD", description: "Google Calendar and Google Tasks integrations, built-in AI coach for a concrete next step, Results for completed Commitments, Sprints, logged focus and check-ins, and coworking Rooms." },
         { "@type": "Offer", name: "Pro Annual", price: "265", priceCurrency: "USD", description: "Pro benefits billed annually: Google Calendar and Google Tasks integrations, built-in AI coach for a concrete next step, Results for completed Commitments, Sprints, logged focus and check-ins, and coworking Rooms." },
      ],
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}


// Site-wide <head> constants shared by every prerendered marketing page. The
// per-route title, description, canonical and og/twitter title/description/url
// are emitted by each route's meta() (see seo.ts) and rendered by <Meta/>.
export function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const schemaEntities = buildSchemaEntities(pathname === "/" || pathname === "/pricing");

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script src="/apollo-tracker.js" />

        {/* Pre-paint logged-in redirect. Synchronous, runs before paint. */}
        <script dangerouslySetInnerHTML={{ __html: AUTH_REDIRECT }} />

        <meta name="theme-color" content="#FAF7F2" />
        <meta
          name="robots"
          content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
        />
        <meta
          name="keywords"
          content="ultradian rhythm, 90-minute productivity, focus timer, collaborative accountability, transparent execution, productivity system, work cycles, peak performance"
        />
        <meta name="author" content="Pete Moulton" />
        {/* Google Search Console: paste your verification code as the content value and remove this comment. */}
        <meta name="google-site-verification" content="" />
        {/* Bing Webmaster Tools: paste your verification code as the content value and remove this comment. */}
        <meta name="msvalidate.01" content="" />

        {/* Open Graph / Twitter site-wide constants. Per-route og:image /
            twitter:image (default or bespoke card) are emitted by each route's
            meta() via pageMeta() in seo.ts, never duplicate them here. */}
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="en_US" />
        <meta property="og:site_name" content="UpSprint.io" />
        <meta name="twitter:card" content="summary_large_image" />

        <meta name="apple-mobile-web-app-title" content="UpSprint.io" />
        <meta name="application-name" content="UpSprint.io" />
        <link rel="icon" type="image/svg+xml" href="/gold-bloom.svg" />
        <link rel="apple-touch-icon" href="/gold-bloom.svg" />

        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="preload"
          as="style"
          href={FONTS_HREF}
          onLoad={(e: React.SyntheticEvent<HTMLLinkElement>) => {
            const el = e.currentTarget;
            el.onload = null;
            el.rel = "stylesheet";
          }}
        />
        <noscript>
          <link rel="stylesheet" href={FONTS_HREF} />
        </noscript>

        {/* Structured data. */}
        <script
          id="upsprint-entity-graph"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaEntities) }}
        />


        {/* Deferred analytics. */}
        <script async src="https://static.opinly.ai/p.js" data-key="pk-f0t2fqBBmTU4n5bUjVgtpcZCqU7ifreyvd3GzOL" />
        <script dangerouslySetInnerHTML={{ __html: CLARITY }} />
        <script dangerouslySetInnerHTML={{ __html: GTAG }} />

        <Meta />
        <Links />
      </head>
      <body className="theme-warm">
        {children}
        <ScrollRestoration />
        <Scripts />
        <script dangerouslySetInnerHTML={{ __html: POSTHOG }} />
      </body>
    </html>
  );
}

export default function Root() {
  return <Outlet />;
}
