/**
 * The single "Start a Sprint" launch path shared by every authenticated
 * trigger (the nav pill and CreateRoomNowButton). AppShell listens for the
 * event and opens the shared Sprint chooser; when AppShell is not mounted the
 * request is persisted and the member is sent into /app, which replays it.
 */
export const OPEN_SPRINT_GUIDE_EVENT = "ultradia:open-sprint-guide";

export function requestSprintGuide(navigate) {
  const launchEvent = new CustomEvent(OPEN_SPRINT_GUIDE_EVENT, { cancelable: true });
  window.dispatchEvent(launchEvent);
  if (!launchEvent.defaultPrevented) {
    try { sessionStorage.setItem("ultradia-open-sprint-guide", "true"); } catch { /* AppShell can still be opened directly. */ }
    navigate("/app");
  }
}
