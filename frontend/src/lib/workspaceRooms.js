// Workspace behavior is separate from the three-value visual brand.
// Keep the existing Room key and per-account session key for returning members.
const WORKSPACE_ROOMS = {
  oneday: {
    room: { key: 'oneday-lounge', name: 'OneDay Founders', mode: 'freeform' },
    welcomePrefix: 'oneday-founders-opened:',
  },
  'group_space_sober-productivity-group': {
    room: { key: 'sober-founders', name: 'Sober Founders', mode: 'freeform' },
    welcomePrefix: 'sober-founders-room-opened:',
  },
};

export const getWorkspaceRoom = (spaceId) => WORKSPACE_ROOMS[spaceId] || null;
