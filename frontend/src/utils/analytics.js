/**
 * Analytics Service, fires events to the internal backend (MongoDB) AND
 * GA4 via gtag(), with UTM attribution persisted to localStorage so Google
 * Ads traffic can be attributed to account_created and subscription_started.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;
const UTM_KEY = 'ultradia_utm_v1';

// ---------------------------------------------------------------------------
// UTM capture + persistence
// Call captureUtmParams() once at app load (App.js / marketing root).
// ---------------------------------------------------------------------------
export const captureUtmParams = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const utm = {
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
      utm_term: params.get('utm_term') || '',
      utm_content: params.get('utm_content') || '',
    };
    // Only persist when at least utm_source is present so we do not overwrite
    // a real attribution with an empty object from a later direct-visit pageview.
    if (utm.utm_source) {
      localStorage.setItem(UTM_KEY, JSON.stringify({ ...utm, captured_at: new Date().toISOString() }));
    }
  } catch { /* storage unavailable */ }
};

export const getPersistedUtm = () => {
  try {
    const raw = localStorage.getItem(UTM_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

// ---------------------------------------------------------------------------
// Referral code capture + persistence
// Call captureReferralCode() once at app load to read ?ref= from the URL and
// persist it to localStorage so it survives the OAuth / magic-link round-trip.
// ---------------------------------------------------------------------------
const REFERRAL_KEY = 'ultradia-referral-code';

export const captureReferralCode = () => {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = (params.get('ref') || '').trim();
    if (ref) {
      localStorage.setItem(REFERRAL_KEY, ref);
    }
  } catch { /* storage unavailable */ }
};

export const getReferralCode = () => {
  try {
    return localStorage.getItem(REFERRAL_KEY) || '';
  } catch {
    return '';
  }
};

export const clearReferralCode = () => {
  try {
    localStorage.removeItem(REFERRAL_KEY);
  } catch { /* ignore */ }
};

// ---------------------------------------------------------------------------
// GA4 helper, safe, fire-and-forget wrapper around window.gtag.
// Silently skips if GA4 has not loaded yet.
// ---------------------------------------------------------------------------
const gtagEvent = (name, params = {}) => {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', name, params);
    }
  } catch { /* gtag not loaded */ }
};

// ---------------------------------------------------------------------------
// Enhanced conversions, set user_data before a conversion event so Google
// Ads can match the lead/purchase to a signed-in Google account.
// Raw email is accepted; Google hashes it server-side (SHA-256).
// ---------------------------------------------------------------------------
const setUserDataForEnhancedConversions = (email) => {
  try {
    if (email && typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('set', 'user_data', { email: email.trim().toLowerCase() });
    }
  } catch { /* ignore */ }
};

// ---------------------------------------------------------------------------
// Session ID (anonymous visitors)
// ---------------------------------------------------------------------------
const getSessionId = () => {
  try {
    let id = sessionStorage.getItem('ultradia-session-id');
    if (!id) {
      id = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      sessionStorage.setItem('ultradia-session-id', id);
    }
    return id;
  } catch {
    return 'unknown';
  }
};

const SIGNUP_ATTRIBUTION_KEY = 'ultradia_signup_attribution_v1';
const SIGNUP_ATTRIBUTION_TTL_MS = 24 * 60 * 60 * 1000;

const saveSignupAttribution = (props = {}) => {
  const section = props.homepage_section || props.section;
  if (!section) return;
  try {
    localStorage.setItem(SIGNUP_ATTRIBUTION_KEY, JSON.stringify({
      homepage_section: section,
      source: props.source || '',
      plan: props.plan || 'free',
      captured_at: Date.now(),
    }));
  } catch { /* storage unavailable */ }
};

const getSignupAttribution = () => {
  try {
    const raw = localStorage.getItem(SIGNUP_ATTRIBUTION_KEY);
    if (!raw) return {};
    const attribution = JSON.parse(raw);
    if (!attribution.captured_at || Date.now() - attribution.captured_at > SIGNUP_ATTRIBUTION_TTL_MS) {
      localStorage.removeItem(SIGNUP_ATTRIBUTION_KEY);
      return {};
    }
    return attribution;
  } catch {
    return {};
  }
};

const clearSignupAttribution = () => {
  try {
    localStorage.removeItem(SIGNUP_ATTRIBUTION_KEY);
  } catch { /* storage unavailable */ }
};

const trackHomepageCta = (props = {}) => {
  try {
    fetch(`${API_URL}/api/analytics/landing-hero`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        variant: 'B',
        event: 'cta_click',
        section: props.section || props.homepage_section,
        plan: props.plan || null,
        session_id: getSessionId(),
        path: window.location.pathname,
      }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* analytics must never block the marketing page */ }
};

// ---------------------------------------------------------------------------
// Core internal tracker, fires to backend MongoDB, fire-and-forget.
// ---------------------------------------------------------------------------
const track = async (eventName, properties = {}) => {
  try {
    const token = localStorage.getItem('ultradia-token');
    const eventData = {
      event: eventName,
      properties: {
        ...properties,
        timestamp: new Date().toISOString(),
        page: window.location.pathname,
        referrer: document.referrer,
        userAgent: navigator.userAgent,
        screenWidth: window.innerWidth,
        screenHeight: window.innerHeight,
      },
      session_id: getSessionId(),
    };
    fetch(`${API_URL}/api/analytics/track`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(eventData),
    }).catch(() => {});
    import('../lib/opinly')
      .then(({ trackOpinlyConversion }) => trackOpinlyConversion(eventName, properties))
      .catch(() => {});
  } catch {
    console.debug('Analytics track error');
  }
};

// ---------------------------------------------------------------------------
// Named event helpers (internal + GA4)
// ---------------------------------------------------------------------------
const analytics = {
  // UTM utilities (re-exported for App.js and marketing root)
  captureUtmParams,
  getPersistedUtm,
  getSignupAttribution,

  // Referral code utilities (re-exported for App.js and auth components)
  captureReferralCode,
  getReferralCode,
  clearReferralCode,

  // --- Page views ---
  pageView: (pageName) => track('page_view', { page_name: pageName }),

  // --- Auth / signup funnel ---
  signupStarted: (props = {}) => {
    const utm = getPersistedUtm();
    const section = props.homepage_section || props.section;
    const funnelProps = {
      ...props,
      ...(section ? { homepage_section: section, section } : {}),
      ...utm,
    };
    saveSignupAttribution(funnelProps);
    track('signup_started', funnelProps);
    gtagEvent('signup_started', {
      source: props.source || 'landing',
      plan: props.plan || 'free',
      homepage_section: section,
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
    // NOTE: qualify_lead is intentionally NOT fired here, it fires only when
    // the user actually engages the signup form (formStart) or submits their
    // email (emailCaptured). Firing it on intent (signupStarted) was inflating
    // the fake 24% conversion rate and hiding the true ~0.3% account_created rate.
  },

  // Fired when the signup/login form is presented and the user first engages it.
  // Marks the 146→form_engaged step in the funnel. Should be fired once per
  // session (guard via useRef in the component).
  formStart: (props = {}) => {
    const utm = getPersistedUtm();
    track('form_start', { ...props, ...utm });
    gtagEvent('form_start', {
      source: props.source || 'auth_page',
      method: props.method || 'email',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
    // This is the real lead signal: person has seen the form AND started filling it.
    gtagEvent('qualify_lead', {
      source: props.source || 'auth_page',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
  },

  // KEY ACTIVATION: fired on a user's first meaningful action (first room_joined
  // or first completed sprint). Deduplicate with a localStorage flag so it fires
  // exactly once per user regardless of device.
  activated: (props = {}) => {
    const ACTIVATED_KEY = 'ultradia-activated-fired';
    try {
      if (localStorage.getItem(ACTIVATED_KEY)) return; // already fired
      localStorage.setItem(ACTIVATED_KEY, '1');
    } catch { /* ignore */ }
    const utm = getPersistedUtm();
    track('activated', { ...props, ...utm });
    gtagEvent('activated', {
      method: props.method || 'room_joined',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
  },

  // KEY CONVERSION: must be marked as a Key Event in GA4 Admin.
  accountCreated: (props = {}) => {
    const utm = getPersistedUtm();
    const attribution = getSignupAttribution();
    const section = props.homepage_section || props.section || attribution.homepage_section;
    const funnelProps = {
      ...props,
      ...(section ? {
        homepage_section: section,
        section,
        signup_source: attribution.source || props.signup_source || '',
      } : {}),
      ...utm,
    };
    track('account_created', funnelProps);
    gtagEvent('account_created', {
      plan: props.plan || 'free',
      source: props.source || 'google_oauth',
      homepage_section: section,
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
    // Standard GA4 recommended event, mark as Key Event in GA4 Admin > Events.
    gtagEvent('sign_up', {
      method: props.source === 'google_oauth' ? 'google' : 'email',
    });
    clearSignupAttribution();
  },

  // Homepage CTA events use the existing landing A/B collection so the
  // historical variant report remains comparable while adding section-level
  // attribution.
  homepageCta: (props = {}) => trackHomepageCta(props),

  // Google Ads lead conversion: visitor provides contact info (email capture,
  // signup form). Email, when available, is passed for enhanced conversions.
  // Also fired automatically inside signupStarted and emailCaptured.
  qualifyLead: (props = {}) => {
    const utm = getPersistedUtm();
    track('qualify_lead', { ...props, ...utm });
    if (props.email) setUserDataForEnhancedConversions(props.email);
    gtagEvent('qualify_lead', {
      source: props.source || 'landing',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
  },

  // Google Ads lead conversion: lead becomes a confirmed activated account.
  // Fire alongside accountCreated, do not call independently of that event.
  // Email is passed for enhanced conversions so Google Ads can match the user.
  closeConvertLead: (props = {}) => {
    const utm = getPersistedUtm();
    track('close_convert_lead', { ...props, ...utm });
    if (props.email) setUserDataForEnhancedConversions(props.email);
    gtagEvent('close_convert_lead', {
      source: props.source || 'google_oauth',
      method: props.source === 'magic_link' ? 'email' : 'google',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
  },

  loginStarted: () => track('login_started'),
  loginCompleted: (method = 'google') => track('login_completed', { method }),
  loginFailed: (reason) => track('login_failed', { reason }),
  logout: () => track('logout'),

  // --- Sprint demo / watch-a-sprint ---
  sprintDemoViewed: (props = {}) => {
    track('sprint_demo_viewed', props);
    gtagEvent('sprint_demo_viewed', {
      source: props.source || 'landing',
      room_type: props.room_type || 'demo',
    });
  },

  // --- Rooms ---
  roomJoined: (props = {}) => {
    track('room_joined', props);
    gtagEvent('room_joined', {
      room_name: props.room_name || '',
      room_type: props.room_type || 'instant',
    });
  },

  // --- Sprint / timer ---
  sprintStarted: (duration, taskTitle) => track('sprint_started', { duration_minutes: duration, task_title: taskTitle }),
  sprintCompleted: (duration, taskTitle) => track('sprint_completed', { duration_minutes: duration, task_title: taskTitle }),
  sprintPaused: (timeRemaining) => track('sprint_paused', { time_remaining_seconds: timeRemaining }),
  sprintAbandoned: (timeRemaining) => track('sprint_abandoned', { time_remaining_seconds: timeRemaining }),

  // KEY ACTIVATION: must be marked as a Key Event in GA4 Admin.
  firstSprintCompleted: (props = {}) => {
    track('first_sprint_completed', props);
    gtagEvent('first_sprint_completed', { room_name: props.room_name || '' });
  },

  // Onboarding activation: the user took the one-tap "start my first sprint"
  // path straight out of onboarding (T004). The authoritative measurement of
  // this is the real sprint_log/commitment it produces; this event is just for
  // the GA4/event funnel.
  onboardingSprintStarted: (props = {}) => {
    track('onboarding_sprint_started', props);
    gtagEvent('onboarding_sprint_started', { duration_minutes: props.duration_minutes || 0 });
  },

  // --- Email capture ---
  emailCaptured: (props = {}) => {
    track('email_captured', props);
    if (props.email) setUserDataForEnhancedConversions(props.email);
    gtagEvent('email_captured', {
      source: props.source || 'landing',
      room_time: props.room_time || '',
    });
    // Google Ads lead conversion: visitor submits their email address.
    const utm = getPersistedUtm();
    gtagEvent('qualify_lead', {
      source: props.source || 'landing',
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
      utm_campaign: utm.utm_campaign,
    });
  },

  // --- Subscription / checkout ---
  checkoutStarted: (props = {}) => {
    const utm = getPersistedUtm();
    track('checkout_started', { ...props, ...utm });
    gtagEvent('checkout_started', {
      plan: props.plan || 'pro',
      price: props.price || 29,
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
    });
  },

  // KEY REVENUE: must be marked as a Key Event in GA4 Admin. Server-side
  // subscription_started also fires via GA4 Measurement Protocol from the
  // Stripe webhook (invoice.payment_succeeded) for accurate revenue tracking.
  subscriptionStarted: (props = {}) => {
    const utm = getPersistedUtm();
    track('subscription_started', { ...props, ...utm });
    gtagEvent('subscription_started', {
      plan: props.plan || 'pro',
      price: props.price || 29,
      mrr: props.mrr || 29,
      utm_source: utm.utm_source,
      utm_medium: utm.utm_medium,
    });
    // Standard GA4 e-commerce purchase event, populates Revenue in GA4.
    // transaction_id is the Stripe Checkout session_id (deduplicates replays).
    if (props.transaction_id) {
      gtagEvent('purchase', {
        transaction_id: props.transaction_id,
        value: props.price || 29,
        currency: 'USD',
        items: [{
          item_id: (props.plan || 'pro') + '_' + (props.billing_period || 'monthly'),
          item_name: 'Upsprint ' + (props.plan || 'Pro') + ' (' + (props.billing_period || 'monthly') + ')',
          price: props.price || 29,
          quantity: 1,
        }],
      });
    }
  },

  pricingViewed: () => track('pricing_viewed'),
  trialStarted: (plan) => track('trial_started', { plan }),
  subscriptionCancelled: (plan) => track('subscription_cancelled', { plan }),

  // --- Tasks ---
  taskCreated: (source = 'manual') => track('task_created', { source }),
  taskCompleted: (source = 'manual') => track('task_completed', { source }),
  taskDeleted: () => track('task_deleted'),

  // --- Google Tasks ---
  googleTasksConnected: () => track('google_tasks_connected'),
  googleTasksSynced: (taskCount) => track('google_tasks_synced', { task_count: taskCount }),
  googleTasksDisconnected: () => track('google_tasks_disconnected'),

  // --- Feature usage ---
  voiceInputUsed: () => track('voice_input_used'),
  circleJoined: (circleId) => track('circle_joined', { circle_id: circleId }),
  circleCreated: () => track('circle_created'),
  feedbackSubmitted: (rating) => track('feedback_submitted', { rating }),
  bulkImportStarted: () => track('bulk_import_started'),
  bulkImportCompleted: (count) => track('bulk_import_completed', { imported_count: count }),
  bulkImportFailed: (reason) => track('bulk_import_failed', { reason }),
  templateDownloaded: () => track('template_downloaded'),
  aiClassificationUsed: () => track('ai_classification_used'),
  aiPlannerUsed: () => track('ai_planner_used'),
  aiSuggestionAccepted: () => track('ai_suggestion_accepted'),
  aiSuggestionRejected: () => track('ai_suggestion_rejected'),
  sessionStarted: () => track('session_started'),
  featureDiscovered: (featureName) => track('feature_discovered', { feature: featureName }),
  onboardingCompleted: () => track('onboarding_completed'),
  onboardingSkipped: () => track('onboarding_skipped'),
  errorOccurred: (errorType, errorMessage) => track('error_occurred', { error_type: errorType, error_message: errorMessage }),

  // Generic passthrough
  track,
};

export default analytics;
