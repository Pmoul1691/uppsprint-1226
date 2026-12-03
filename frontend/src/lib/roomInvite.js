// Existing /login renders Today for signed-in members, or the host's sign-in
// template otherwise. Carry both the immediate Room and the post-auth target.
export function liveRoomInvitePath(key) {
  const room = String(key || '');
  const redirect = `/home?room=${encodeURIComponent(room)}`;
  return `/login?${new URLSearchParams({ room, redirect }).toString()}`;
}
