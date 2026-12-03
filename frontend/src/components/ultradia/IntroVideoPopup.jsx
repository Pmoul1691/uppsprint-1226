import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { BrandText } from "../Logo";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

// First-visit "welcome video" popup for the marketing homepage.
//
// Auto-opens ONCE, the first time a visitor lands on the page, then never
// again (the "seen" marker is stored per-browser in localStorage). On return
// visits it renders nothing. The marker is the video's own identity, so when you
// publish a NEW video (change `videoId`/`src`) it no longer matches and the
// popup shows again for everyone, exactly once.
//
// Configure it from LandingPage's INTRO_VIDEO object:
//   - Hosted (YouTube/Vimeo): set provider + videoId
//   - Self-hosted file:        set src, e.g. "/videos/intro.mp4"
// Leave both empty and the popup stays fully dormant, nothing renders in dev
// or production, until you set a source.
//
// SSR-safe: this is part of the prerendered (SSG island) homepage, so every
// browser API is touched only inside effects, never during render.

const STORAGE_KEY = "ultradia-intro-video-seen";
const OPEN_DELAY_MS = 700;

function buildEmbedUrl(provider, videoId) {
  if (provider === "vimeo") {
    return `https://player.vimeo.com/video/${videoId}?autoplay=1&title=0&byline=0&portrait=0`;
  }
  // Default: YouTube on the privacy-enhanced no-cookie domain.
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`;
}

const IntroVideoPopup = ({
  provider = "youtube",
  videoId = "",
  src = "",
  title = "Welcome to UpSprint.io",
  description = "",
}) => {
  const [open, setOpen] = useState(false);

  const sourceKey = videoId || src || "";
  const hasSource = Boolean(sourceKey);

  // Decide whether to open, client only, once per browser per video source.
  // With no video configured the popup stays fully dormant everywhere (nothing
  // renders) until you set `videoId`/`src`.
  useEffect(() => {
    if (!hasSource) return undefined;

    let seen = false;
    try {
      // The marker is the source identity, so swapping in a new video
      // re-triggers the popup exactly once per browser.
      seen = window.localStorage.getItem(STORAGE_KEY) === sourceKey;
    } catch (e) {
      seen = false;
    }
    if (seen) return undefined;

    const t = window.setTimeout(() => {
      setOpen(true);
      try {
        window.localStorage.setItem(STORAGE_KEY, sourceKey);
      } catch (e) {
        /* storage unavailable, popup simply shows again next visit */
      }
    }, OPEN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hasSource, sourceKey]);

  // Lock body scroll while open.
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) setOpen(false); }}
      title={title}
      overlayClassName="fixed inset-0 z-[150] flex items-center justify-center bg-[#202124]/80 p-3 backdrop-blur-sm sm:p-6"
      className="relative w-full max-w-3xl overflow-hidden rounded-2xl border border-[#dadce0] bg-white shadow-[0_20px_80px_-20px_rgba(0,0,0,0.5)]"
      testId="intro-video-popup"
    >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-7 py-4 border-b border-[#f8f9fa]">
          <div>
            <p className="text-[10px] sm:text-[11px] tracking-[0.22em] font-semibold text-[#1a73e8]">
              WELCOME
            </p>
            <h2
              className="text-lg sm:text-xl font-semibold text-neutral-900 mt-1"
              style={{ fontFamily: "Roboto, sans-serif" }}
            >
              <BrandText>{title}</BrandText>
            </h2>
            {description ? (
              <p className="text-sm text-[#5F6368] mt-1 max-w-xl">{description}</p>
            ) : null}
          </div>
          <button
            onClick={() => setOpen(false)}
            className="shrink-0 text-neutral-500 hover:text-neutral-900 transition-colors p-2 rounded-full hover:bg-neutral-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1A73E8]"
            aria-label="Close"
            data-testid="intro-video-popup-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Video */}
        <div className="relative w-full aspect-video bg-[#16171A]">
          {videoId ? (
            <iframe
              className="absolute inset-0 w-full h-full"
              src={buildEmbedUrl(provider, videoId)}
              title={title}
              frameBorder="0"
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
              allowFullScreen
              data-testid="intro-video-popup-iframe"
            />
          ) : (
            <video
              className="absolute inset-0 w-full h-full object-contain bg-black"
              src={src}
              controls
              autoPlay
              muted
              playsInline
              data-testid="intro-video-popup-video"
            />
          )}
        </div>
    </AccessibleDialog>
  );
};

export default IntroVideoPopup;
