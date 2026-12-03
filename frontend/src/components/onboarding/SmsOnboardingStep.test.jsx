import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import SmsOnboardingStep, { normalizeSmsPhone } from './SmsOnboardingStep';
import useSmsOnboarding from './useSmsOnboarding';
import { toast } from '@/lib/toast';

jest.mock('@/lib/toast', () => ({ toast: { warning: jest.fn() } }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const config = {
  eligible: true, attempt: 1, phone: '', source: 'onboarding',
  consent_text: 'Text me the reminders, nudges and check-ins I select from UpSprint (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.',
};
const claim = { ...config, prompt_id: 'prompt-one' };
const reply = (body, ok = true) => Promise.resolve({ ok, json: async () => body });
let node, root, originalFetch;

beforeEach(() => {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
  originalFetch = global.fetch;
  global.fetch = jest.fn((url) => reply(url.endsWith('/shown') ? claim : {
    success: true, confirmation_status: 'queued',
  }));
  toast.warning.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  global.fetch = originalFetch;
});

async function renderStep(onContinue = jest.fn()) {
  await act(async () => root.render(<SmsOnboardingStep config={config} apiUrl="" onContinue={onContinue} />));
  return onContinue;
}
async function enterPhone(value) {
  await act(async () => {
    const input = node.querySelector('input[type=tel]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function checkConsent() {
  await act(async () => {
    node.querySelector('input[name=sms_morning_enabled]').click();
    node.querySelector('input[name=sms_consent]').click();
  });
}
async function submit() {
  await act(async () => node.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}
function skipButton() {
  return [...node.querySelectorAll('button')].find((button) => button.textContent === 'Not now');
}

test('top-right close skips without opting in or waiting for the network', async () => {
  const onContinue = await renderStep();
  global.fetch.mockClear();
  await act(async () => {
    node.querySelector('button[aria-label="Skip text reminders"]').click();
  });
  expect(onContinue).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls.every(([url]) => !url.endsWith('/opt-in'))).toBe(true);
});

test.each([
  ['312-555-0101', '+13125550101'], ['1 (312) 555-0101', '+13125550101'],
  ['+44 20 7946 0018', '+442079460018'], ['', null], ['123', null],
])('reuses E.164 normalization for %s', (input, expected) => {
  expect(normalizeSmsPhone(input)).toBe(expected);
});

test('consent starts unchecked and one primary button requires number plus checkbox', async () => {
  await renderStep();
  const checkbox = node.querySelector('input[name=sms_consent]');
  const primary = node.querySelector('button[type=submit]');
  expect(checkbox.checked).toBe(false);
  expect(primary.disabled).toBe(true);
  expect(node.querySelectorAll('button[type=submit]')).toHaveLength(1);
  expect(node.textContent).toContain('Want text reminders?');
  expect(node.textContent).toContain(config.consent_text);
  expect([...node.querySelectorAll('input[type=checkbox]')].every(input => !input.checked)).toBe(true);
  await enterPhone('3125550101');
  expect(primary.disabled).toBe(true);
  await checkConsent();
  expect(primary.disabled).toBe(false);
  await enterPhone('123');
  expect(primary.disabled).toBe(true);
  await submit();
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/opt-in'))).toBe(false);
});

test('saves normalized phone and explicit consent, then continues', async () => {
  const onContinue = await renderStep();
  await enterPhone('(312) 555-0101');
  await checkConsent();
  await submit();
  const [, options] = global.fetch.mock.calls.find(([url]) => url.endsWith('/opt-in'));
  expect(JSON.parse(options.body)).toEqual({
    prompt_id: 'prompt-one', phone: '+13125550101', consent: true,
    sms_morning_enabled: true, sms_session_reminders_enabled: false,
    sms_live_nudges_enabled: false, sms_checkin_enabled: false,
  });
  expect(onContinue).toHaveBeenCalledWith({ success: true, confirmation_status: 'queued' });
});

test('valid phone and consent still require a selected text type', async () => {
  await renderStep();
  await enterPhone('3125550101');
  await act(async () => node.querySelector('input[name=sms_consent]').click());
  const primary = node.querySelector('button[type=submit]');
  expect(primary.disabled).toBe(true);
  await submit();
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/opt-in'))).toBe(false);
  await act(async () => node.querySelector('input[name=sms_checkin_enabled]').click());
  expect(primary.disabled).toBe(false);
  await act(async () => node.querySelector('input[name=sms_checkin_enabled]').click());
  expect(primary.disabled).toBe(true);
});

test.each(['sms_morning_enabled', 'sms_session_reminders_enabled', 'sms_live_nudges_enabled', 'sms_checkin_enabled'])(
  'sends only the selected type %s', async (field) => {
    await renderStep();
    await enterPhone('3125550101');
    await act(async () => {
      node.querySelector(`input[name=${field}]`).click();
      node.querySelector('input[name=sms_consent]').click();
    });
    await submit();
    const [, options] = global.fetch.mock.calls.find(([url]) => url.endsWith('/opt-in'));
    const body = JSON.parse(options.body);
    for (const key of ['sms_morning_enabled', 'sms_session_reminders_enabled', 'sms_live_nudges_enabled', 'sms_checkin_enabled']) {
      expect(body[key]).toBe(key === field);
    }
  },
);

test('Not now continues immediately without waiting for the shown request', async () => {
  let resolveShown;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => { resolveShown = resolve; }));
  const onContinue = await renderStep();
  expect(node.querySelector('button[type=submit]').disabled).toBe(true);
  await act(async () => skipButton().click());
  expect(onContinue).toHaveBeenCalledTimes(1);
  await act(async () => resolveShown({ ok: true, json: async () => claim }));
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/not-now'))).toBe(true);
  expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/opt-in'))).toBe(false);
});

test('Not now works when the server is unavailable', async () => {
  global.fetch.mockRejectedValue(new Error('offline'));
  const onContinue = await renderStep();
  expect(node.querySelector('[role=alert]').textContent).toContain('Not now');
  await act(async () => skipButton().click());
  expect(onContinue).toHaveBeenCalledTimes(1);
});

test('skip recording failure does not block continuation', async () => {
  global.fetch.mockImplementation((url) => url.endsWith('/shown')
    ? reply(claim) : Promise.reject(new Error('offline')));
  const onContinue = await renderStep();
  await act(async () => skipButton().click());
  expect(onContinue).toHaveBeenCalledTimes(1);
});

test('failed opt-in keeps consent optional and Not now available', async () => {
  global.fetch.mockImplementation((url) => url.endsWith('/shown')
    ? reply(claim) : reply({ detail: 'Could not save.' }, false));
  const onContinue = await renderStep();
  await enterPhone('3125550101');
  await checkConsent();
  await submit();
  expect(node.querySelector('[role=alert]').textContent).toBe('Could not save.');
  expect(onContinue).not.toHaveBeenCalled();
  await act(async () => skipButton().click());
  expect(onContinue).toHaveBeenCalledTimes(1);
});

test('saved consent with unavailable confirmation is explained, not silently called sent', async () => {
  global.fetch.mockImplementation((url) => reply(url.endsWith('/shown') ? claim : {
    success: true, confirmation_status: 'disabled',
  }));
  const onContinue = await renderStep();
  await enterPhone('3125550101');
  await checkConsent();
  await submit();
  expect(toast.warning).toHaveBeenCalledWith("Texts are on. We couldn't send the confirmation text.");
  expect(onContinue).toHaveBeenCalledTimes(1);
});

test('StrictMode repeated shown requests share one prompt and never pre-check consent', async () => {
  await act(async () => root.render(
    <React.StrictMode><SmsOnboardingStep config={config} apiUrl="" onContinue={jest.fn()} /></React.StrictMode>,
  ));
  expect(node.querySelector('input[name=sms_consent]').checked).toBe(false);
  expect(node.querySelector('[role=alert]')).toBeNull();
});

function Probe({ userId }) {
  const { prompt } = useSmsOnboarding(userId, '');
  return <span>{prompt?.phone || 'no prompt'}</span>;
}
test('account switching ignores a previous account response', async () => {
  let resolveOld;
  global.fetch.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
    .mockImplementationOnce(() => reply({ ...config, phone: 'new-account' }));
  await act(async () => root.render(<Probe userId="old" />));
  await act(async () => root.render(<Probe userId="new" />));
  expect(node.textContent).toBe('new-account');
  await act(async () => resolveOld({ ok: true, json: async () => ({ ...config, phone: 'old-account' }) }));
  expect(node.textContent).toBe('new-account');
});
