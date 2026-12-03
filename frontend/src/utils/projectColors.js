// Shared project color map, imported by CommitmentLedger (AppShell) and
// CommitmentsList (FocusPage) so the palette stays in one place.
// Maps the six backend ALLOWED_COLORS to the Mist + Coral palette. The keys
// are backend contract values and deliberately remain stable.
export const PROJECT_COLORS = {
  amber: 'var(--status-error)', // coral momentum
  clay:  'var(--app-action)', // coral action
  moss:  'var(--status-success)', // sea-glass recovery
  plum:  'var(--status-planning)', // slate proof
  slate: 'var(--text-secondary)', // slate focus
  sand:  'var(--status-info)', // mist depth
};

export const projectDotColor = (colorName) =>
  PROJECT_COLORS[colorName] || PROJECT_COLORS.amber;
