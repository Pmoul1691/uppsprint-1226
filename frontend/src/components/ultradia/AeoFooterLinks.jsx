import React from "react";
import { Link } from "react-router-dom";
import { AEO_LINKS } from "../../data/aeoPages";

export default function AeoFooterLinks() {
  return <nav aria-label="For real estate" className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-sm">
    {AEO_LINKS.map(link => <Link key={link.to} to={link.to} className="text-[#4A4A5A] hover:text-[#0B0B12] transition-colors">{link.label}</Link>)}
  </nav>;
}
