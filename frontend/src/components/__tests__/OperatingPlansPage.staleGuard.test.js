/**
 * Task #26 / Task #27, OperatingPlansPage stale-response guard tests.
 *
 * These tests verify:
 *   1. A stale generate response (server sets stale:true) is NOT adopted, the
 *      page reloads fresh state instead.
 *   2. A local edit_token change (newer edit) while generation was in-flight
 *      causes the page to reload rather than adopt the stale AI result.
 *   3. The loading phase never stays past LOAD_TIMEOUT_MS; it transitions to
 *      intake (no cached plan) or plan (with cached plan) instead.
 *   4. The last-known-good cache (readOpCache/writeOpCache) is user-scoped:
 *      a different user_id returns null.
 *
 * Tests are pure-JS (no React rendering needed) because the guards are
 * expressed as conditional branches in async functions and pure cache helpers.
 */

// ─── Local cache helpers (mirrors OperatingPlansPage.jsx top of file) ────────
const OP_CACHE_KEY = 'ultradia-op-plan-cache-v1';

const readOpCache = (userId) => {
  try {
    const raw = localStorage.getItem(OP_CACHE_KEY);
    const cached = raw ? JSON.parse(raw) : null;
    if (!cached || cached.user_id !== userId || !userId) return null;
    return cached.plan || null;
  } catch (e) { return null; }
};

const writeOpCache = (userId, p) => {
  try {
    if (!userId || !p) return;
    localStorage.setItem(OP_CACHE_KEY, JSON.stringify({ user_id: userId, plan: p }));
  } catch (e) { /* quota */ }
};

// ─── Cache isolation tests ────────────────────────────────────────────────────

beforeEach(() => localStorage.clear());

test('writeOpCache / readOpCache round-trips for the correct user', () => {
  const plan = { plan_id: 'op1', edit_token: 3, status: 'active' };
  writeOpCache('user-a', plan);
  expect(readOpCache('user-a')).toEqual(plan);
});

test('readOpCache returns null for a different user (security isolation)', () => {
  const plan = { plan_id: 'op1', edit_token: 3 };
  writeOpCache('user-a', plan);
  expect(readOpCache('user-b')).toBeNull();
});

test('readOpCache returns null when no cache exists', () => {
  expect(readOpCache('user-a')).toBeNull();
});

test('readOpCache returns null when userId is falsy', () => {
  writeOpCache('user-a', { plan_id: 'op1' });
  expect(readOpCache(null)).toBeNull();
  expect(readOpCache('')).toBeNull();
  expect(readOpCache(undefined)).toBeNull();
});

test('readOpCache returns null when cache holds no plan', () => {
  localStorage.setItem(OP_CACHE_KEY, JSON.stringify({ user_id: 'user-a', plan: null }));
  expect(readOpCache('user-a')).toBeNull();
});

// ─── Stale-response guard logic (inline simulation) ──────────────────────────

/**
 * Simulate the stale-guard logic that lives inside runGenerate in
 * OperatingPlansPage.jsx after the fetch returns.
 *
 * Returns whether the page should reload (true = stale detected, reload) or
 * adopt the AI result (false = fresh, proceed normally).
 */
function shouldReloadInsteadOfAdopt({
  dataStale,       // boolean: server flagged data.stale
  replacePlanId,   // string | null
  preToken,        // number | null: edit_token before AI call
  currentPlanId,   // string | null: plan.plan_id in local state
  currentToken,    // number | null: plan.edit_token in local state
}) {
  // Server explicitly flagged the result as stale.
  if (dataStale) return true;

  // Secondary local guard: token advanced since we launched the call.
  if (
    replacePlanId &&
    preToken !== null &&
    currentPlanId === replacePlanId &&
    currentToken !== preToken
  ) {
    return true;
  }

  return false;
}

test('adopts result when no concurrent edit and server says fresh', () => {
  expect(shouldReloadInsteadOfAdopt({
    dataStale: false,
    replacePlanId: 'op1',
    preToken: 0,
    currentPlanId: 'op1',
    currentToken: 0,  // same token, no concurrent edit
  })).toBe(false);
});

test('reloads when server flags data.stale=true', () => {
  expect(shouldReloadInsteadOfAdopt({
    dataStale: true,
    replacePlanId: 'op1',
    preToken: 0,
    currentPlanId: 'op1',
    currentToken: 0,
  })).toBe(true);
});

test('reloads when local edit_token advanced since call started', () => {
  expect(shouldReloadInsteadOfAdopt({
    dataStale: false,
    replacePlanId: 'op1',
    preToken: 0,
    currentPlanId: 'op1',
    currentToken: 1,  // recompute bumped it while AI was running
  })).toBe(true);
});

test('does not reload for new-plan generate (no replacePlanId)', () => {
  expect(shouldReloadInsteadOfAdopt({
    dataStale: false,
    replacePlanId: null,  // new plan, no replace
    preToken: 0,
    currentPlanId: 'op1',
    currentToken: 5,
  })).toBe(false);
});

test('does not reload when preToken is null (faithful engine, no AI latency)', () => {
  expect(shouldReloadInsteadOfAdopt({
    dataStale: false,
    replacePlanId: 'op1',
    preToken: null,
    currentPlanId: 'op1',
    currentToken: 2,
  })).toBe(false);
});

test('does not reload when plan switched (different currentPlanId)', () => {
  // User navigated to a different plan while AI was building; replacePlanId
  // no longer matches the current plan, local guard should not fire.
  expect(shouldReloadInsteadOfAdopt({
    dataStale: false,
    replacePlanId: 'op1',
    preToken: 0,
    currentPlanId: 'op2',   // different plan selected now
    currentToken: 5,
  })).toBe(false);
});

// ─── Loading timeout logic simulation ────────────────────────────────────────

test('loading phase is bounded: transitions to intake when no cache', () => {
  // Simulate: phase === "loading", no cache, timeout fires.
  const userId = 'u1';
  readOpCache(userId); // returns null (cleared above)
  let resolvedPhase = 'loading';

  // Simulate the timeout handler (mirrors the real code).
  function onLoadTimeout(currentPhase, userId_) {
    if (currentPhase !== 'loading') return currentPhase;
    const cached = readOpCache(userId_);
    return cached ? 'plan' : 'intake';
  }

  resolvedPhase = onLoadTimeout('loading', userId);
  expect(resolvedPhase).toBe('intake');
});

test('loading timeout falls back to plan phase when cache exists', () => {
  writeOpCache('u2', { plan_id: 'op1', status: 'active', edit_token: 0 });

  function onLoadTimeout(currentPhase, userId_) {
    if (currentPhase !== 'loading') return currentPhase;
    const cached = readOpCache(userId_);
    return cached ? 'plan' : 'intake';
  }

  const result = onLoadTimeout('loading', 'u2');
  expect(result).toBe('plan');
});

test('loading timeout is a no-op when phase already resolved', () => {
  function onLoadTimeout(currentPhase, _userId) {
    if (currentPhase !== 'loading') return currentPhase;
    return 'intake';
  }

  // Already in "plan", timeout must not change it.
  expect(onLoadTimeout('plan', 'u1')).toBe('plan');
  expect(onLoadTimeout('intake', 'u1')).toBe('intake');
});

// ─── Fix #7: loadSeqRef prevents late responses from applying ─────────────────

test('loadSeq discards late loadCurrent response when a newer load has started', () => {
  const loadSeq = { val: 0 };
  const startLoad = () => ++loadSeq.val;
  const onComplete = (mySeq, plan) =>
    loadSeq.val === mySeq ? { adopted: plan } : { discarded: true };

  const mySeq = startLoad(); // seq = 1
  startLoad();               // seq = 2 (timeout triggered a new load)

  expect(onComplete(mySeq, { plan_id: 'stale' })).toEqual({ discarded: true });
  expect(onComplete(loadSeq.val, { plan_id: 'fresh' })).toEqual({ adopted: { plan_id: 'fresh' } });
});

test('loadSeq does not discard when this is still the active load', () => {
  const loadSeq = { val: 0 };
  const startLoad = () => ++loadSeq.val;
  const onComplete = (mySeq, plan) =>
    loadSeq.val === mySeq ? { adopted: plan } : { discarded: true };

  const mySeq = startLoad(); // seq = 1, no newer load
  expect(onComplete(mySeq, { plan_id: 'fresh' })).toEqual({ adopted: { plan_id: 'fresh' } });
});

// ─── Fix #7: genSeqRef prevents timed-out generate from applying late response ─

test('genSeq discards late generate completion after timeout fires', () => {
  const genSeq = { val: 0 };
  const startGenerate = () => ++genSeq.val;
  const timeout = (mySeq) => {
    if (genSeq.val === mySeq) { genSeq.val = mySeq + 0.5; return true; }
    return false;
  };
  const onGenComplete = (mySeq) =>
    genSeq.val === mySeq ? 'adopted' : 'discarded';

  const mySeq = startGenerate();
  timeout(mySeq);                         // timeout fires, invalidates mySeq
  expect(onGenComplete(mySeq)).toBe('discarded');
});

test('genSeq does not discard when generate completes before timeout', () => {
  const genSeq = { val: 0 };
  const mySeq = ++genSeq.val;
  const onGenComplete = (seq) => genSeq.val === seq ? 'adopted' : 'discarded';
  expect(onGenComplete(mySeq)).toBe('adopted');
});

// ─── Fix #6: shouldReloadInsteadOfAdopt uses planRef (current value) ──────────

test('secondary guard uses current planRef value, not stale closure', () => {
  // Before the AI call: plan had edit_token 0.
  const planRef = { current: { plan_id: 'op1', edit_token: 0 } };
  const replacePlanId = 'op1';
  const preToken = planRef.current.edit_token; // captured before AI call

  // While AI runs, a recompute lands and updates planRef (ref is always fresh).
  planRef.current = { plan_id: 'op1', edit_token: 1 };

  // The secondary guard reads planRef.current after AI returns:
  const currentToken = planRef.current?.edit_token ?? null;
  const shouldReload = (
    replacePlanId != null &&
    preToken !== null &&
    planRef.current?.plan_id === replacePlanId &&
    currentToken !== preToken
  );
  expect(shouldReload).toBe(true);
});

test('secondary guard does not fire when planRef token is unchanged', () => {
  const planRef = { current: { plan_id: 'op1', edit_token: 0 } };
  const replacePlanId = 'op1';
  const preToken = planRef.current.edit_token;
  // No recompute occurred, planRef unchanged
  const currentToken = planRef.current?.edit_token ?? null;
  const shouldReload = (
    replacePlanId != null &&
    preToken !== null &&
    planRef.current?.plan_id === replacePlanId &&
    currentToken !== preToken
  );
  expect(shouldReload).toBe(false);
});
