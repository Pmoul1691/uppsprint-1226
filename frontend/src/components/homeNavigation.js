/**
 * Keeps the authenticated home page's first-run decision explicit and easy to
 * verify. Deep links never call this helper: they mount their purpose-specific
 * app tab directly from App.js.
 */
export const getHomeNavigationOutcome = (tab, isFirstRunEligible) => {
  if (isFirstRunEligible && tab === 'Focus') {
    return {
      tab,
      launchFirstRun: true,
      markFirstRunLaunched: false,
    };
  }

  return {
    tab,
    launchFirstRun: false,
    markFirstRunLaunched: Boolean(isFirstRunEligible),
  };
};