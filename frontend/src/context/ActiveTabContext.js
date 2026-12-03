import { createContext } from "react";

// Mirrors the logged-in AppShell's CURRENT tab name up to App.js so root-level
// floaters can react to it, e.g. FloatingTimer hides on the Focus tab, where
// the full-size timer card is already on screen. Same setter-as-value pattern
// as AppWarmContext; default is a no-op so consumers outside a provider are safe.
export const ActiveTabContext = createContext(() => {});
