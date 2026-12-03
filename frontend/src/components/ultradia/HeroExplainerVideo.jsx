import React, { useState } from "react";
import { Play } from "lucide-react";

// Lightweight "click-to-play" video facade for the marketing homepage.
//
// On initial load it renders ONLY a poster image + a play button, no third-party
// player, no iframe, no cookies, so it costs almost nothing on the prerendered
// (SSG island) homepage and never hurts LCP. The real hosted player (YouTube or
// Vimeo) is mounted only after the visitor clicks play.
//
// YouTube poster thumbnails are derived automatically from the video id; for
// Vimeo (or to override) pass an explicit `poster` URL. When no poster resolves,
// it falls back to a branded gradient so the facade always looks intentional.

const YT_POSTER_LEVELS = ["maxresdefault", "hqdefault"]; // maxres isn't always present

function buildEmbedUrl(provider, videoId) {
  if (provider === "vimeo") {
    return `https://player.vimeo.com/video/${videoId}?autoplay=1&title=0&byline=0&portrait=0`;
  }
  // Default: YouTube on the privacy-enhanced no-cookie domain.
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`;
}

const HeroExplainerVideo = ({
  provider = "youtube",
  videoId,
  title = "Watch the demo",
  description = "",
  poster,
  className = "",
}) => {
  const [playing, setPlaying] = useState(false);
  const [ytLevel, setYtLevel] = useState(0);

  // No video configured → render nothing (keeps the live homepage clean).
  if (!videoId) return null;

  const ytPoster =
    provider === "youtube"
      ? `https://i.ytimg.com/vi/${videoId}/${YT_POSTER_LEVELS[Math.min(ytLevel, YT_POSTER_LEVELS.length - 1)]}.jpg`
      : null;
  const resolvedPoster = poster || ytPoster;
  const embedUrl = buildEmbedUrl(provider, videoId);

  return (
    <div
      className={`relative w-full aspect-video rounded-2xl overflow-hidden g-elev bg-[#16171A] ${className}`}
      data-testid="hero-explainer-video"
    >
      {playing ? (
        <iframe
          className="absolute inset-0 w-full h-full"
          src={embedUrl}
          title={title}
          frameBorder="0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          data-testid="hero-explainer-iframe"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className="group absolute inset-0 w-full h-full flex items-center justify-center cursor-pointer"
          aria-label={`Play video: ${title}`}
          data-testid="hero-explainer-play"
        >
          {resolvedPoster ? (
            <img
              src={resolvedPoster}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover"
              loading="lazy"
              onError={() => setYtLevel((l) => l + 1)}
            />
          ) : (
            <span
              className="absolute inset-0 bg-gradient-to-br from-[#1A73E8] to-[#1B66C9]"
              aria-hidden="true"
            />
          )}
          <span
            className="absolute inset-0 bg-black/25 group-hover:bg-black/35 transition-colors"
            aria-hidden="true"
          />
          <span className="relative flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white/95 shadow-lg group-hover:scale-105 transition-transform">
            <Play className="w-7 h-7 sm:w-8 sm:h-8 text-[#1A73E8] translate-x-0.5" fill="currentColor" />
          </span>
        </button>
      )}

      {/* VideoObject structured data so search engines can index the video. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "VideoObject",
            name: title,
            description: description || title,
            ...(resolvedPoster ? { thumbnailUrl: resolvedPoster } : {}),
            embedUrl,
          }),
        }}
      />
    </div>
  );
};

export default HeroExplainerVideo;
