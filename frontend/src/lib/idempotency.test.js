import { stableIdempotencyKey } from './idempotency';

describe('stableIdempotencyKey', () => {
  it('reuses a key while a failed operation retries the same payload', () => {
    const operationRef = { current: null };
    const payload = { title: 'Review the brief', priority: 'high' };

    const firstKey = stableIdempotencyKey(operationRef, payload);
    expect(stableIdempotencyKey(operationRef, { ...payload })).toBe(firstKey);
  });

  it('rotates the key for an edited payload and after the prior operation succeeds', () => {
    const operationRef = { current: null };
    const payload = { title: 'Review the brief', priority: 'high' };

    const firstKey = stableIdempotencyKey(operationRef, payload);
    const editedKey = stableIdempotencyKey(operationRef, { ...payload, title: 'Ship the brief' });
    expect(editedKey).not.toBe(firstKey);

    operationRef.current = null;
    expect(stableIdempotencyKey(operationRef, payload)).not.toBe(editedKey);
  });

  it('keeps a reviewed bulk import stable and rotates for a changed file or review', () => {
    const operationRef = { current: null };
    const payload = {
      file: { name: 'commitments.csv', size: 128, lastModified: 1000 },
      reviewedPayload: { valid_rows: 1, rows: [{ row_number: 1, title: 'Review the brief' }] },
    };

    const firstKey = stableIdempotencyKey(operationRef, payload);
    expect(stableIdempotencyKey(operationRef, {
      file: { ...payload.file },
      reviewedPayload: { ...payload.reviewedPayload, rows: [...payload.reviewedPayload.rows] },
    })).toBe(firstKey);

    const changedFileKey = stableIdempotencyKey(operationRef, {
      ...payload,
      file: { ...payload.file, name: 'updated-commitments.csv' },
    });
    expect(changedFileKey).not.toBe(firstKey);

    const reviewOperationRef = { current: null };
    const reviewedKey = stableIdempotencyKey(reviewOperationRef, payload);
    const changedReviewKey = stableIdempotencyKey(reviewOperationRef, {
      ...payload,
      reviewedPayload: {
        ...payload.reviewedPayload,
        rows: [{ ...payload.reviewedPayload.rows[0], title: 'Ship the brief' }],
      },
    });
    expect(changedReviewKey).not.toBe(reviewedKey);
  });
});