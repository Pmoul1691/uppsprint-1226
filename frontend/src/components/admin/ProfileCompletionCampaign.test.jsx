import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProfileCompletionCampaign from './ProfileCompletionCampaign';

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('ProfileCompletionCampaign', () => {
  let root;
  let container;

  beforeEach(() => {
    global.fetch = jest.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('previews without sending and uses the frozen draft for test and real sends', async () => {
    const phrase = 'SEND PROFILE COMPLETION CAMPAIGN TO 12 USERS';
    fetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        draft_id: 'pcomp_1',
        recipient_count: 12,
        confirmation_phrase: phrase,
        html: '<p>Preview</p>',
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, status: 'sent' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, sent_count: 12, failed_count: 0 }) });

    await act(async () => root.render(<ProfileCompletionCampaign API_URL="" token="admin-token" />));
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => container.querySelector('[data-testid="button-campaign-preview"]').click());
    expect(container.querySelector('[data-testid="campaign-recipient-count"]').textContent).toBe('12');
    expect(fetch.mock.calls[0][0]).toContain('/preview');

    await act(async () => container.querySelector('[data-testid="button-campaign-send-test"]').click());
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ draft_id: 'pcomp_1' });

    const input = container.querySelector('[data-testid="input-campaign-confirmation"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, phrase);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => container.querySelector('[data-testid="button-campaign-send"]').click());
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
      draft_id: 'pcomp_1',
      confirmation: phrase,
    });
    expect(container.querySelector('[data-testid="button-campaign-send"]').disabled).toBe(true);
  });
});