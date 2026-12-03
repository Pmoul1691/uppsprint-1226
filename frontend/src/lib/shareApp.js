// "Share app" invite: one tap opens the device share sheet, or copies the
// link where no share sheet exists (most desktop browsers).
// The link carries ?ref=<referral code>; captureReferralCode() stores it on
// arrival and every sign-in path attributes the new account to the sharer.

export const SHARE_HOSTS = {
  fultonGrace: 'https://fultongrace.upsprint.io',
  soberFounders: 'https://soberfounders.upsprint.io',
  upsprint: 'https://upsprint.io',
};

const firstName = (user) => String(user?.first_name || user?.name || '').trim().split(/\s+/)[0] || '';

// program: 'fulton-grace' | 'sober-founders' | null
export function buildShareInvite({ user, program = null, referralCode = '' }) {
  const ref = String(referralCode || '').trim();
  const query = ref ? `ref=${encodeURIComponent(ref)}` : '';
  let url;
  let programName;
  if (program === 'fulton-grace') {
    // Signed-out root is the Fulton Grace sign-in page with the Install button.
    url = `${SHARE_HOSTS.fultonGrace}/${query ? `?${query}` : ''}`;
    programName = 'Fulton Grace Focus';
  } else if (program === 'sober-founders') {
    url = `${SHARE_HOSTS.soberFounders}/${query ? `?${query}` : ''}`;
    programName = 'Sober Founders';
  } else {
    url = `${SHARE_HOSTS.upsprint}/auth${query ? `?${query}` : ''}`;
    programName = 'UpSprint';
  }
  const who = firstName(user);
  const opener = who
    ? `${who} invited you to focus with them on ${programName}.`
    : `You're invited to focus on ${programName}.`;
  const text = `${opener} Join a Sprint: ${url}\nPowered by UpSprint.io`;
  return { title: programName, text, url };
}

async function copyText(text, nav) {
  if (nav?.clipboard?.writeText) {
    await nav.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand && document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy unavailable');
}

// Returns 'shared' | 'cancelled' | 'copied' | 'failed'.
export async function shareInvite(invite, nav = typeof navigator !== 'undefined' ? navigator : undefined) {
  // The link is already inside `text`; passing `url` too makes several apps
  // paste it twice.
  const payload = { title: invite.title, text: invite.text };
  if (nav?.share && (!nav.canShare || nav.canShare(payload))) {
    try {
      await nav.share(payload);
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
      // Fall through to copying (e.g. share blocked by the browser).
    }
  }
  try {
    await copyText(invite.url, nav);
    return 'copied';
  } catch {
    return 'failed';
  }
}
