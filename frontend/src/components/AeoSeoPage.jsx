import React from "react";
import { Link, useNavigate } from "react-router-dom";
import MetaDescription from "./MetaDescription";
import JsonLd from "./JsonLd";
import UltradiaNav from "./ultradia/UltradiaNav";
import UltradiaFooter from "./ultradia/UltradiaFooter";
import { BrandText } from "./Logo";

const SITE = "https://upsprint.io";
const AUTHOR = {
  "@type": "Person", name: "Peter Moulton",
  url: "https://ultradianpartners.com/peter-moulton",
  sameAs: ["https://www.linkedin.com/in/petemoulton/", "https://ultradianpartners.com"],
};
const heading = "text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-6 tracking-tight";
const paragraph = "text-base text-[color:var(--text-secondary)] leading-relaxed";

function LinkedCopy({ text, links = [] }) {
  let parts = [text];
  links.forEach(({ label, to }) => {
    parts = parts.flatMap(part => typeof part !== "string" ? [part] : part.split(label).flatMap((piece, i) => [
      ...(i ? [to.startsWith("https://")
        ? <a href={to} target="_blank" rel="noopener noreferrer" className="underline" key={to}>{label}</a>
        : <Link to={to} className="underline" key={to}>{label}</Link>] : []), piece,
    ]));
  });
  return parts.map((part, i) => <React.Fragment key={i}>{typeof part === "string" ? <BrandText>{part}</BrandText> : part}</React.Fragment>);
}

// Optional answer-first variant of the shared SEO layout. Legacy pages keep
// their exact existing rendering in SeoLandingPage.
export default function AeoSeoPage({ page, onStartFree }) {
  const navigate = useNavigate();
  const url = SITE + page.route;
  const schema = [
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: page.h1, item: url },
      ],
    },
    {
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: page.faqs.map(f => ({
        "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
    ...(page.isArticle ? [
      { "@context": "https://schema.org", "@type": "DefinedTerm", "@id": url + "#term", url, name: "Ultradian Method©", description: page.answer, subjectOf: { "@id": url + "#article" } },
      { "@context": "https://schema.org", "@type": "Article", "@id": url + "#article", headline: page.h1, description: page.metaDescription, mainEntityOfPage: url, author: AUTHOR, about: { "@id": url + "#term" }, citation: page.source.href },
    ] : []),
  ];
  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <MetaDescription title={page.metaTitle} description={page.metaDescription} url={page.route} noSuffix />
      {schema.map((data, i) => <JsonLd key={i} data={data} />)}
      <UltradiaNav onSignIn={() => navigate("/auth?mode=login")} onStartFree={onStartFree} />
      <main>
        <section className="pt-16 pb-16 md:pt-24 md:pb-14 px-6 md:px-12">
          <div className="max-w-3xl mx-auto">
            <h1 className="text-3xl md:text-[2.75rem] font-display font-normal leading-tight tracking-tight mb-6"><BrandText>{page.h1}</BrandText></h1>
            <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-5 md:p-6">
              <p className="text-lg leading-relaxed"><BrandText>{page.answer}</BrandText></p>
            </div>
            {page.byline && <p className="text-sm text-[color:var(--text-secondary)] mt-6"><BrandText>{page.byline}</BrandText></p>}
          </div>
        </section>
        {page.keyTakeaways && <section className="py-12 px-6 md:px-12 bg-[var(--bg-alt)]">
          <div className="max-w-3xl mx-auto">
            <h2 className={heading}>Key takeaways</h2>
            <ul className="list-disc pl-5 space-y-4">{page.keyTakeaways.map(text => <li key={text} className={paragraph}><BrandText>{text}</BrandText></li>)}</ul>
          </div>
        </section>}
        {page.sections.map(section => <section key={section.heading} className="py-12 px-6 md:px-12">
          <div className="max-w-3xl mx-auto">
            <h2 className={heading}>{section.heading}</h2>
            {section.steps && <ol className="list-decimal pl-5 space-y-4 mb-6">{section.steps.map(step => <li className={paragraph} key={step}><BrandText>{step}</BrandText></li>)}</ol>}
            <p className={paragraph}><LinkedCopy text={section.body} links={section.links} /></p>
          </div>
        </section>)}
        {page.source && <section className="px-6 md:px-12 pb-12">
          <p className="max-w-3xl mx-auto text-sm text-[color:var(--text-secondary)]">Source: <a href={page.source.href} target="_blank" rel="noopener noreferrer nofollow" className="underline">{page.source.attribution}</a></p>
        </section>}
        <section className="py-12 px-6 md:px-12 bg-[var(--bg-alt)]">
          <div className="max-w-3xl mx-auto">
            <h2 className={heading}>Common questions</h2>
            <div className="space-y-3">{page.faqs.map(f => <details key={f.q} className="rounded-xl border border-[var(--border-light)] bg-white p-5">
              <summary className="cursor-pointer font-medium"><BrandText>{f.q}</BrandText></summary>
              <p className={"mt-3 " + paragraph}><BrandText>{f.a}</BrandText></p>
            </details>)}</div>
          </div>
        </section>
        <section className="py-14 px-6 md:px-12 text-center">
          {page.closingCta && <h2 className={heading}>{page.closingCta}</h2>}
          <button onClick={onStartFree} className="bg-[var(--accent)] text-[color:var(--action-text)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all">Start free</button>
        </section>
      </main>
      <UltradiaFooter />
    </div>
  );
}
