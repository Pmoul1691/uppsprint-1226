import React from 'react';

/**
 * Official brand logos for the public Integrations surfaces.
 *
 * Two variants per integration:
 *   - {Name}Logo      → ICON / square mark (perfect for small tiles 56-80px)
 *   - {Name}Wordmark  → full wordmark (for wider hero cards if/when needed)
 *
 * Sources:
 *   - Google Calendar, Wikimedia Commons (Google's official 2020 icon)
 *   - Google Tasks, Wikimedia Commons (Google's official 2021 icon)
 *   - Anthropic, simpleicons.org (official mark, brand color #CC785C)
 *   - Follow Up Boss, followupboss.com brand asset (full-color wordmark);
 *                       icon variant is the same SVG with cropped viewBox
 *
 * Files live in /app/frontend/public/integrations/, same-origin so they
 * render fast, work offline, and never broken-image while loading.
 */

export const GoogleCalendarLogo = ({ className = "w-12 h-12" }) => (
  <img
    src="/integrations/google-calendar.svg"
    alt="Google Calendar"
    className={`${className} object-contain`}
  />
);

export const GoogleTasksLogo = ({ className = "w-12 h-12" }) => (
  <img
    src="/integrations/google-tasks.svg"
    alt="Google Tasks"
    className={`${className} object-contain`}
  />
);

export const AnthropicClaudeLogo = ({ className = "w-12 h-12" }) => (
  <img
    src="/integrations/anthropic-mark.svg"
    alt="Claude AI by Anthropic"
    className={`${className} object-contain`}
  />
);

export const FollowUpBossLogo = ({ className = "w-12 h-12" }) => (
  <img
    src="/integrations/followupboss-icon.svg"
    alt="Follow Up Boss"
    className={`${className} object-contain`}
  />
);

export const FollowUpBossWordmark = ({ className = "h-10" }) => (
  <img
    src="/integrations/followupboss-wordmark.svg"
    alt="Follow Up Boss"
    className={`${className} object-contain`}
  />
);
