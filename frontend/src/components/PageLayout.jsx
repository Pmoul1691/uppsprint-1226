import React from 'react';
import { useNavigate } from 'react-router-dom';
import UltradiaNav from './ultradia/UltradiaNav';
import { BrandWord, LogoMark } from './Logo';
import { FultonGraceLogo } from './FultonGraceBrand';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';

/**
 * Consistent page layout for content pages (FAQ, Research, Privacy, Terms, etc.)
 * Uses the same UltradiaNav as the homepage so public pages share one nav.
 */
const PageLayout = ({ children, title, subtitle, badge, heroMarkSrc, heroMarkAlt = '' }) => {
  const navigate = useNavigate();
  const fultonGrace = isFultonGraceHost();
  
  return (
    <div className="min-h-screen bg-[var(--bg-alt)]">
      <UltradiaNav />
      
      {/* Hero Header */}
      <header className="py-14 md:py-16 px-6 md:px-12 bg-white border-b border-neutral-100">
        <div className="max-w-4xl mx-auto text-center">
          {heroMarkSrc && (
            <img
              src={heroMarkSrc}
              alt={heroMarkAlt}
              className="mx-auto mb-5 h-16 w-16"
              width="64"
              height="64"
            />
          )}
          {badge && (
            <span className="inline-block text-xs font-medium text-ink uppercase tracking-wider mb-4">
              {badge}
            </span>
          )}
          <h1 className="text-4xl md:text-5xl font-normal text-neutral-900 tracking-tight font-display mb-4">
            {title}
          </h1>
          {subtitle && (
            <p className="text-lg text-neutral-600 max-w-2xl mx-auto">
              {subtitle}
            </p>
          )}
        </div>
      </header>
      
      {/* Content */}
      <main className="py-12 md:py-16 px-6 md:px-12">
        <div className="max-w-4xl mx-auto">
          {children}
        </div>
      </main>
      
      {/* Footer */}
      <footer className="py-12 px-6 md:px-12 border-t border-neutral-100 bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div 
              className="flex items-center gap-2 cursor-pointer" 
              onClick={() => navigate('/')}
            >
              {fultonGrace ? <FultonGraceLogo className="h-10 w-auto" /> : <LogoMark className="w-7 h-7 text-base" />}
              {fultonGrace ? null : <span className="text-neutral-900" style={{ fontFamily: "Roboto, sans-serif", fontWeight: 600 }}><BrandWord>UpSprint.io</BrandWord></span>}
            </div>
            <div className="flex items-center gap-8">
              <a href="/privacy" className="text-sm text-neutral-500 hover:text-neutral-900 transition-colors">Privacy</a>
              <a href="/terms" className="text-sm text-neutral-500 hover:text-neutral-900 transition-colors">Terms</a>
              <a href="/faq" className="text-sm text-neutral-500 hover:text-neutral-900 transition-colors">FAQ</a>
              <a href="mailto:support@upsprint.io" className="text-sm text-neutral-500 hover:text-neutral-900 transition-colors">Contact</a>
            </div>
            <p className="text-sm text-neutral-400">
              © 2026 1691 Inc. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PageLayout;
