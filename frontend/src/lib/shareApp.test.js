import { buildShareInvite, shareInvite } from './shareApp';

const member = { name: 'Pete Rivera' };

test('links each person to their own program home and tags who shared it', () => {
  const fg = buildShareInvite({ user: member, program: 'fulton-grace', referralCode: 'AB12' });
  expect(fg.url).toBe('https://fultongrace.upsprint.io/?ref=AB12');
  expect(fg.text).toBe('Pete invited you to focus with them on Fulton Grace Focus. Join a Sprint: https://fultongrace.upsprint.io/?ref=AB12\nPowered by UpSprint.io');

  expect(buildShareInvite({ user: member, program: 'sober-founders', referralCode: 'AB12' }).url)
    .toBe('https://soberfounders.upsprint.io/?ref=AB12');

  const main = buildShareInvite({ user: member, referralCode: 'AB12' });
  expect(main.url).toBe('https://upsprint.io/auth?ref=AB12');
  expect(main.text).toContain('Pete invited you to focus with them on UpSprint. Join a Sprint: https://upsprint.io/auth?ref=AB12');
  expect(main.text).not.toMatch(/—|--/);
});

test('still shares a clean link without a name or referral code', () => {
  const invite = buildShareInvite({ user: {}, referralCode: '' });
  expect(invite.url).toBe('https://upsprint.io/auth');
  expect(invite.text.startsWith("You're invited to focus on UpSprint. Join a Sprint: https://upsprint.io/auth\n")).toBe(true);
});

describe('shareInvite', () => {
  const invite = buildShareInvite({ user: member, referralCode: 'AB12' });

  test('opens the native share sheet when the device has one', async () => {
    const nav = { share: jest.fn().mockResolvedValue(undefined), canShare: () => true, clipboard: { writeText: jest.fn() } };
    await expect(shareInvite(invite, nav)).resolves.toBe('shared');
    expect(nav.share).toHaveBeenCalledWith({ title: 'UpSprint', text: invite.text });
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  test('closing the share sheet does nothing else', async () => {
    const abort = Object.assign(new Error('closed'), { name: 'AbortError' });
    const nav = { share: jest.fn().mockRejectedValue(abort), clipboard: { writeText: jest.fn() } };
    await expect(shareInvite(invite, nav)).resolves.toBe('cancelled');
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  test('copies the link where no share sheet exists', async () => {
    const nav = { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } };
    await expect(shareInvite(invite, nav)).resolves.toBe('copied');
    expect(nav.clipboard.writeText).toHaveBeenCalledWith('https://upsprint.io/auth?ref=AB12');
  });

  test('copies the link when the browser blocks the share sheet', async () => {
    const nav = { share: jest.fn().mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' })),
      clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } };
    await expect(shareInvite(invite, nav)).resolves.toBe('copied');
  });
});
