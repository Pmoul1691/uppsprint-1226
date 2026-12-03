export function createIdempotencyKey() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (_error) {
    // Fall through to a browser-compatible unique operation key.
  }
  return `op_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

/**
 * Keep one key for an unchanged pending payload. A failed/lost response can
 * then be retried safely; editing the payload starts a distinct operation.
 */
export function stableIdempotencyKey(operationRef, payload) {
  const fingerprint = JSON.stringify(payload);
  if (operationRef.current?.fingerprint === fingerprint) {
    return operationRef.current.key;
  }
  const key = createIdempotencyKey();
  operationRef.current = { fingerprint, key };
  return key;
}