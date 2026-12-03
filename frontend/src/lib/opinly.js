import { createOpinlyClient } from '@opinly/backend';
import { imageUrl } from '@opinly/shared';

export const OPINLY_CONFIG = Object.freeze({
  imagesPrefix: 'https://cdn.opinly.ai/FEWRQoM_yoIcY_UHsQTE7',
  siteUrl: 'https://upsprint.io',
  siteName: 'UpSprint.io',
  blogPrefix: 'blog',
});

// Opinly's content API does not allow browser CORS requests. Keep the typed SDK
// in the browser, pointed at a same-origin bridge which calls the same SDK with
// the private OPINLY secret on the server.
export const opinly = createOpinlyClient({
  apiKey: 'same-origin-proxy',
  url: '/api/opinly',
});

export function opinlyImageUrl(fileKey) {
  return fileKey ? imageUrl(fileKey, OPINLY_CONFIG) : '';
}

export function identifyOpinlyUser(user) {
  if (typeof window === 'undefined' || !user?.email) return undefined;

  let attempts = 0;
  const identify = () => {
    attempts += 1;
    if (window.opinly?.identify) {
      window.opinly.identify({
        email: user.email,
        userId: user.user_id || user.id,
      });
      return true;
    }
    return attempts >= 20;
  };

  if (identify()) return undefined;
  const timer = window.setInterval(() => {
    if (identify()) window.clearInterval(timer);
  }, 500);
  return () => window.clearInterval(timer);
}

export function trackOpinlyConversion(eventName, properties = {}) {
  if (typeof window === 'undefined' || !window.opinly?.track) return;

  const standardEvent = {
    account_created: 'sign_up',
    trial_started: 'start_trial',
    subscription_started: 'subscribe',
  }[eventName];

  if (standardEvent) {
    window.opinly.track(standardEvent, properties);
  }
}