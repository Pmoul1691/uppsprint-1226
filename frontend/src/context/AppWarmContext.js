import { createContext } from "react";

// Lets the logged-in AppShell report whether its CURRENT tab is on the warm
// palette so App.js-root floaters (FAB, FloatingTimer, Toaster), which render
// OUTSIDE the AppShell scope div and therefore can't inherit `.theme-app-warm`
//, can mirror the exact same scope. Value is the `setAppShellWarm` setter;
// default is a no-op so consumers outside a provider are safe.
export const AppWarmContext = createContext(() => {});
