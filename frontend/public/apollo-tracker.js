// Loaded in the document head by both the marketing and app HTML shells.
// Keep the guard on window so hydration and client-side navigation cannot inject a second copy.
(function () {
  if (window.__upsprintApolloTrackerStarted) return;
  window.__upsprintApolloTrackerStarted = true;

  var script = document.createElement('script');
  script.async = true;
  script.src =
    'https://assets.apollo.io/micro/website-tracker/tracker.iife.js?' +
    Math.random().toString(36).slice(2);
  script.onload = function () {
    window.trackingFunctions.onLoad({ appId: '6aa582886b3811001c37e934' });
  };
  document.head.appendChild(script);
})();