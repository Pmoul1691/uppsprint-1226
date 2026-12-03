import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import html2canvas from 'html2canvas';
import { BrandText } from './Logo';
import { authFetch } from '../lib/queryClient';
import {
  PUBLIC_LOG_SETTINGS_PATH,
  copyText,
  linkedInShareUrl,
  openShareWindow,
  publicLogShareText,
  publicLogUrl,
  xShareUrl,
} from '../lib/publicLog';

// Public work log block: share the live page when it is on, otherwise point
// the member at the opt-in in their profile.
export const PublicLogShare = ({ isDarkMode, isOpen, streak, onOpenSettings }) => {
  const [publicLog, setPublicLog] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    authFetch('/api/profile/public-log')
      .then((data) => { if (!cancelled) setPublicLog(data || { enabled: false }); })
      .catch(() => { if (!cancelled) setPublicLog({ enabled: false }); });
    return () => { cancelled = true; };
  }, [isOpen]);

  if (!publicLog) return null;
  const live = publicLog.enabled && publicLog.handle;
  const box = `mt-6 rounded-2xl border p-4 ${isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]'}`;
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';

  if (!live) {
    return (
      <div className={box} data-testid="share-public-log-offer">
        <p className={`font-semibold ${textPrimary}`}>Work in public</p>
        <p className={`text-sm mt-1 ${textSecondary}`}>
          Get a public page with your streak and Sprint counts that you can share on LinkedIn or X.
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-3 px-4 py-2 rounded-full text-sm font-semibold bg-app-action text-[var(--app-on-action)] hover:opacity-90"
          data-testid="share-public-log-enable"
        >
          Turn on your public work log
        </button>
      </div>
    );
  }

  const url = publicLogUrl(publicLog.handle);
  const copyLink = async () => {
    const ok = await copyText(url);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className={box} data-testid="share-public-log">
      <p className={`font-semibold ${textPrimary}`}>Your public work log</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="block text-sm mt-1 text-app-action hover:underline break-all"
        data-testid="share-public-log-url"
      >
        {url}
      </a>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copyLink}
          className={`px-4 py-2 rounded-full text-sm font-semibold border ${
            isDarkMode ? 'border-[#3c4043] text-white' : 'border-[var(--border-light)] text-[var(--ink)]'
          }`}
          data-testid="share-public-log-copy"
        >
          {copied ? 'Link copied' : 'Copy link'}
        </button>
        <button
          type="button"
          onClick={() => openShareWindow(linkedInShareUrl(url))}
          className="px-4 py-2 rounded-full text-sm font-semibold bg-[#0A66C2] text-white"
          data-testid="share-public-log-linkedin"
        >
          Share to LinkedIn
        </button>
        <button
          type="button"
          onClick={() => openShareWindow(xShareUrl(url, publicLogShareText(streak)))}
          className="px-4 py-2 rounded-full text-sm font-semibold bg-[#202124] text-white"
          data-testid="share-public-log-x"
        >
          Share to X
        </button>
      </div>
    </div>
  );
};

const ShareStreakCard = ({ isDarkMode, user, stats, isOpen, onClose }) => {
  const navigate = useNavigate();
  const cardRef = useRef(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedImage, setGeneratedImage] = useState(null);
  const [selectedStyle, setSelectedStyle] = useState('coral');
  const openPublicLogSettings = () => {
    onClose?.();
    navigate(PUBLIC_LOG_SETTINGS_PATH);
  };

  const styles = {
    coral: {
      bg: 'bg-gradient-to-br from-[#202124] via-[#202124] to-[#202124]',
      accent: 'var(--app-action)',
      text: 'text-white',
      border: 'border-app-action/30',
    },
    light: {
      bg: 'bg-gradient-to-br from-[var(--surface)] via-[var(--surface)] to-[var(--section-tint)]',
      accent: 'var(--app-action)',
      text: 'text-[var(--ink)]',
      border: 'border-[var(--border-light)]',
    },
    crimson: {
      bg: 'bg-gradient-to-br from-[#1a0a0a] via-[#2a1515] to-[#1a0a0a]',
      accent: '#ea4335',
      text: 'text-white',
      border: 'border-[#ea4335]/30',
    },
  };

  const currentStyle = styles[selectedStyle];

  const generateImage = async () => {
    if (!cardRef.current) return;
    
    setIsGenerating(true);
    try {
      const canvas = await html2canvas(cardRef.current, {
        scale: 2,
        backgroundColor: null,
        useCORS: true,
      });
      const dataUrl = canvas.toDataURL('image/png');
      setGeneratedImage(dataUrl);
    } catch (err) {
      console.error('Error generating image:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadImage = () => {
    if (!generatedImage) return;
    const link = document.createElement('a');
    link.download = `ultradia-streak-${stats?.streak || 0}-days.png`;
    link.href = generatedImage;
    link.click();
  };

  const shareToTwitter = () => {
    const text = encodeURIComponent(
      `🔥 ${stats?.streak || 0} day streak on @UltradiaApp! ${stats?.sprints || 0} sprints completed, ${stats?.focusHours || 0} hours of deep focus. Join the community of focused executors!`
    );
    const url = encodeURIComponent('https://upsprint.io');
    window.open(`https://twitter.com/intent/tweet?text=${text}&url=${url}`, '_blank');
  };

  const shareToLinkedIn = () => {
    const url = encodeURIComponent('https://upsprint.io');
    const title = encodeURIComponent(`${stats?.streak || 0} Day Focus Streak on UpSprint.io`);
    const summary = encodeURIComponent(
      `I've completed ${stats?.sprints || 0} focus sprints and ${stats?.focusHours || 0} hours of deep work using the Ultradian Rhythm method.`
    );
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${url}&title=${title}&summary=${summary}`, '_blank');
  };

  const copyToClipboard = async () => {
    if (!generatedImage) return;
    try {
      const response = await fetch(generatedImage);
      const blob = await response.blob();
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': blob })
      ]);
      alert('Image copied to clipboard!');
    } catch (err) {
      console.error('Failed to copy:', err);
      alert('Failed to copy image. Try downloading instead.');
    }
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Share Your Streak"
      description="Generate a shareable card of your accomplishments."
      overlayClassName="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
      className={`rounded-2xl w-full max-w-2xl overflow-hidden ${isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]'}`}
    >
          {/* Header */}
          <div className={`p-6 border-b ${isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]'}`}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className={`text-xl font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                  Share Your Streak
                </h2>
                <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                  Generate a shareable card of your accomplishments
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close Share Your Streak"
                className={`p-2 rounded-full transition-colors ${isDarkMode ? 'hover:bg-[#292a2d]' : 'hover:bg-[var(--section-tint)]'}`}
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Style Selector */}
          <div className={`px-6 py-4 border-b ${isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]'}`}>
            <p className={`text-sm mb-3 ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>Choose a style:</p>
            <div className="flex gap-3">
              {Object.entries(styles).map(([key, style]) => (
                <button
                  key={key}
                  onClick={() => { setSelectedStyle(key); setGeneratedImage(null); }}
                  className={`w-12 h-12 rounded-lg border-2 transition-all ${style.bg} ${
                    selectedStyle === key 
                      ? 'ring-2 ring-app-action ring-offset-2 ring-offset-transparent scale-110'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                  title={key.charAt(0).toUpperCase() + key.slice(1)}
                />
              ))}
            </div>
          </div>

          {/* Card Preview */}
          <div className="p-6">
            <div className="flex justify-center mb-6">
              <div
                ref={cardRef}
                className={`w-[400px] p-8 rounded-2xl border-2 ${currentStyle.bg} ${currentStyle.border}`}
                style={{ aspectRatio: '1 / 1' }}
              >
                {/* Logo */}
                <div className="flex items-center justify-center mb-6">
                  <svg width="40" height="40" viewBox="0 0 100 100" fill="none">
                    <circle cx="50" cy="50" r="45" stroke={currentStyle.accent} strokeWidth="2" opacity="0.3"/>
                    <circle cx="50" cy="50" r="35" stroke={currentStyle.accent} strokeWidth="2" opacity="0.5"/>
                    <circle cx="50" cy="50" r="25" stroke={currentStyle.accent} strokeWidth="2" opacity="0.7"/>
                    <circle cx="50" cy="50" r="15" fill={currentStyle.accent}/>
                  </svg>
                  <span className={`ml-3 text-xl font-bold tracking-wider ${currentStyle.text}`} style={{ color: '#C15E5F' }}>
                    UpSprint.io
                  </span>
                </div>

                {/* Streak Number */}
                <div className="text-center mb-6">
                  <div className="flex items-center justify-center gap-3">
                    <span className="text-6xl">🔥</span>
                    <span 
                      className="text-7xl font-semibold"
                      style={{ color: currentStyle.accent }}
                    >
                      {stats?.streak || 0}
                    </span>
                  </div>
                  <p className={`text-lg font-semibold mt-2 ${currentStyle.text}`}>Day Streak</p>
                </div>

                {/* Stats Grid */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                  <div className="text-center">
                    <p 
                      className="text-2xl font-bold"
                      style={{ color: currentStyle.accent }}
                    >
                      {stats?.sprints || 0}
                    </p>
                    <p className={`text-xs ${currentStyle.text} opacity-70`}>Sprints</p>
                  </div>
                  <div className="text-center">
                    <p 
                      className="text-2xl font-bold"
                      style={{ color: currentStyle.accent }}
                    >
                      {stats?.focusHours || 0}h
                    </p>
                    <p className={`text-xs ${currentStyle.text} opacity-70`}>Focus Time</p>
                  </div>
                  <div className="text-center">
                    <p 
                      className="text-2xl font-bold"
                      style={{ color: currentStyle.accent }}
                    >
                      {stats?.completionRate || 0}%
                    </p>
                    <p className={`text-xs ${currentStyle.text} opacity-70`}>Completion</p>
                  </div>
                </div>

                {/* User Name */}
                <div className="text-center">
                  <p className={`text-sm ${currentStyle.text} opacity-60`}>
                    {user?.name || 'Ultradian Athlete'}
                  </p>
                </div>

                {/* Footer */}
                <div className="mt-6 pt-4 border-t border-white/10 text-center">
                  <p className={`text-xs ${currentStyle.text} opacity-40`}>
                    <BrandText>Join the community at UpSprint.io</BrandText>
                  </p>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            {!generatedImage ? (
              <button
                onClick={generateImage}
                disabled={isGenerating}
                className="w-full py-3 rounded-xl font-semibold text-[var(--app-on-action)] bg-app-action hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
                data-testid="generate-card-btn"
              >
                {isGenerating ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    Generating...
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    Generate Card
                  </>
                )}
              </button>
            ) : (
              <div className="space-y-4">
                {/* Share Buttons */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={downloadImage}
                    className={`py-3 rounded-xl font-medium transition-colors flex items-center justify-center gap-2 ${
                      isDarkMode 
                        ? 'bg-[#292a2d] text-white hover:bg-[#3c4043]' 
                        : 'bg-[var(--section-tint)] text-[var(--ink)] hover:bg-[var(--border-light)]'
                    }`}
                    data-testid="download-card-btn"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Download
                  </button>
                  <button
                    onClick={copyToClipboard}
                    className={`py-3 rounded-xl font-medium transition-colors flex items-center justify-center gap-2 ${
                      isDarkMode 
                        ? 'bg-[#292a2d] text-white hover:bg-[#3c4043]' 
                        : 'bg-[var(--section-tint)] text-[var(--ink)] hover:bg-[var(--border-light)]'
                    }`}
                    data-testid="copy-card-btn"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                    Copy
                  </button>
                </div>

                {/* Social Share Buttons */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={shareToTwitter}
                    className="py-3 rounded-xl font-medium bg-[#202124] text-white hover:bg-black transition-colors flex items-center justify-center gap-2"
                    data-testid="share-twitter-btn"
                  >
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/>
                    </svg>
                    Share on X
                  </button>
                  <button
                    onClick={shareToLinkedIn}
                    className="py-3 rounded-xl font-medium bg-[#0A66C2] text-white hover:bg-[#1B66C9] transition-colors flex items-center justify-center gap-2"
                    data-testid="share-linkedin-btn"
                  >
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                    </svg>
                    Share on LinkedIn
                  </button>
                </div>

                {/* Regenerate */}
                <button
                  onClick={() => setGeneratedImage(null)}
                  className={`w-full py-2 rounded-xl text-sm font-medium transition-colors ${
                    isDarkMode 
                      ? 'text-neutral-400 hover:text-white' 
                      : 'text-[var(--text-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  ← Back to customize
                </button>
              </div>
            )}

            <PublicLogShare
              isDarkMode={isDarkMode}
              isOpen={isOpen}
              streak={stats?.streak || 0}
              onOpenSettings={openPublicLogSettings}
            />
          </div>
    </AccessibleDialog>
  );
};

export default ShareStreakCard;
