// Runs on upsprint.io and the legacy ultradia.io transition host. If the user
// is signed in there, hand the session token
// (plus profile + personal day-start) to the extension so no separate login
// is ever needed. Only ever ADDS auth; a logged-out tab never clears the
// extension's stored session (sign-out is explicit, from the popup).
(() => {
  const send = () => {
    try {
      const token = localStorage.getItem("ultradia-token");
      if (!token) return;
      chrome.runtime.sendMessage({
        type: "ultradia-auth",
        token,
        user: localStorage.getItem("ultradia-user"),
        dayStart: localStorage.getItem("ultradia-day-start"),
      });
    } catch (e) {
      // Extension context invalidated (updated/reloaded) or storage blocked:
      // nothing to do; the next page load will retry.
    }
  };

  send();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") send();
  });
})();
