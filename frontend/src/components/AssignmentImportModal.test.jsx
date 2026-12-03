import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import AssignmentImportModal, { hasOneDayMembership } from './AssignmentImportModal';

describe('AssignmentImportModal', () => {
  beforeAll(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete global.IS_REACT_ACT_ENVIRONMENT;
  });

  test('recognizes an ONEDAY cohort without granting access itself', () => {
    expect(hasOneDayMembership({ oneday_cohort_member: true })).toBe(true);
    expect(hasOneDayMembership({ cohort_memberships: [{ code: 'ONEDAY' }] })).toBe(true);
    expect(hasOneDayMembership({ cohort: 'other' })).toBe(false);
  });

  test('explains privacy and accepted source files on upload', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => { root.render(<AssignmentImportModal isOpen onClose={() => {}} />); });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toMatch(/does not retain the uploaded document/i);
    expect(container.textContent).toMatch(/TXT, DOCX, or PDF/i);
    act(() => { root.unmount(); });
  });

  test('previews rows and applies the edited backend contract', async () => {
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          draft_id: 'assignment_draft_123',
          rows: [{
            row_id: 'row_123',
            title: 'Read chapter 4',
            description: 'Prepare notes',
            due: 'Friday',
            deadline: '2026-09-25',
            confidence: 0.9,
            source_excerpt: 'Read chapter 4 by Friday',
            duplicate_warning: false,
          }],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ detail: 'The response was interrupted.' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ imported_count: 1, skipped_count: 0 }),
      });
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => { root.render(<AssignmentImportModal isOpen onClose={() => {}} />); });

    const fileInput = container.querySelector('input[type="file"]');
    const file = new File(['Read chapter 4 by Friday'], 'week-four.txt', { type: 'text/plain' });
    Object.defineProperty(fileInput, 'files', { value: [file] });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[aria-label="Title for assignment 1"]').value).toBe('Read chapter 4');
    await act(async () => {
      container.querySelector('[aria-label="Title for assignment 1"]').value = 'Finish chapter 4';
      container.querySelector('[aria-label="Title for assignment 1"]').dispatchEvent(new Event('input', { bubbles: true }));
      Array.from(container.querySelectorAll('button')).find((button) => /Add 1 commitment/.test(button.textContent)).click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const applyBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(applyBody.draft_id).toBe('assignment_draft_123');
    expect(applyBody.idempotency_key).toBeTruthy();
    expect(applyBody.rows).toEqual([expect.objectContaining({
      row_id: 'row_123',
      deadline: '2026-09-25',
    })]);
    expect(container.textContent).toMatch(/response was interrupted/i);
    await act(async () => {
      Array.from(container.querySelectorAll('button')).find((button) => /Add 1 commitment/.test(button.textContent)).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    const retryBody = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(retryBody.idempotency_key).toBe(applyBody.idempotency_key);
    expect(container.textContent).toMatch(/1 added · 0 skipped/);

    act(() => { root.unmount(); });
    fetchMock.mockRestore();
  });
});