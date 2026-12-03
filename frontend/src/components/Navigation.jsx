import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandWord, LogoMark } from './Logo';
import { FultonGraceLogo } from '@/components/FultonGraceBrand';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';

const Navigation = () => {
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const fultonGrace = isFultonGraceHost();

  const handleNavClick = (e, path) => {
    e.preventDefault();
    setIsMobileMenuOpen(false);
    if (path.startsWith('/')) {
      navigate(path);
    } else if (path.startsWith('#')) {
      // Handle hash links - navigate home first then scroll
      navigate('/');
      setTimeout(() => {
        document.querySelector(path)?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      window.location.href = path;
    }
  };

  const handleGoogleLogin = () => {
    const currentUrl = window.location.origin;
    window.location.href = `${API_URL}/api/oauth/start/google?final_destination=${encodeURIComponent(currentUrl)}`;
  };

  return (
    <nav className="sticky top-0 z-50 bg-[var(--surface)] backdrop-blur-xl border-b border-[var(--border-light)]">
      <div className="max-w-7xl mx-auto px-6 md:px-12">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <div 
            className="flex items-center gap-2 cursor-pointer" 
            onClick={() => navigate('/')}
          >
            {fultonGrace ? <FultonGraceLogo className="h-10 w-auto" /> : <>
              <LogoMark className="w-8 h-8 text-[var(--accent)]" />
              <span className="text-lg text-[var(--ink)] font-display font-semibold"><BrandWord>UpSprint.io</BrandWord></span>
            </>}
          </div>
          
          {/* Desktop Nav Links */}
          <div className="hidden md:flex items-center gap-8">
            <a href="/why-ultradia" className="text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors">The Method</a>
            <a href="/integrations" className="text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors" data-testid="nav-integrations-link">Integrations</a>
            <a href="/community" className="text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors">Community</a>
            <a href="/blog" className="text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors">Blog</a>
            <a href="/about" className="text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors">About</a>
          </div>
          
          {/* Desktop CTA */}
          <button
            onClick={handleGoogleLogin}
            className="hidden md:flex bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] motion-safe:hover:-translate-y-px rounded-full px-5 py-2 text-sm font-semibold transition-all duration-200 active:scale-95 shadow-[var(--shadow-sm)] items-center gap-2"
            data-testid="nav-google-login"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#fff"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#fff"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#fff"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#fff"/>
            </svg>
            {fultonGrace ? "Continue with Google" : "Start your free trial"}
          </button>

          {/* Mobile Hamburger Button */}
          <button 
            className="md:hidden p-2 text-[var(--text-secondary)] hover:text-[var(--ink)]"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={isMobileMenuOpen}
            data-testid="hamburger-menu"
          >
            {isMobileMenuOpen ? (
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>

        {/* Mobile Menu */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div 
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="md:hidden overflow-hidden"
            >
              <div className="space-y-1 pt-2 pb-4">
                {[
                  { href: '/why-ultradia', label: 'The Method' },
                  { href: '/integrations', label: 'Integrations' },
                  { href: '/community', label: 'Community' },
                  { href: '/blog', label: 'Blog' },
                  { href: '/about', label: 'About' }
                ].map((item, index) => (
                  <motion.a 
                    key={item.href}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.05 }}
                    href={item.href}
                    onClick={(e) => handleNavClick(e, item.href)}
                    className="block px-4 py-3 text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] hover:bg-[var(--section-tint)] rounded-lg transition-colors"
                  >
                    {item.label}
                  </motion.a>
                ))}
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25 }}
                  className="pt-3 mt-3 border-t border-[var(--border-light)]"
                >
                  <button 
                    onClick={() => { setIsMobileMenuOpen(false); handleGoogleLogin(); }}
                    className="w-full bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] motion-safe:hover:-translate-y-px rounded-full px-5 py-3 text-sm font-semibold transition-all flex items-center justify-center gap-2 shadow-[var(--shadow-sm)]"
                    data-testid="mobile-google-login"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#fff"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#fff"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#fff"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#fff"/>
                    </svg>
                    {fultonGrace ? "Continue with Google" : "Start your free trial"}
                  </button>
                </motion.div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </nav>
  );
};

export default Navigation;
