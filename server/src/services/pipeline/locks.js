// Shared: in-memory locks, one promise chain per key. Enough because only one backend runs at a time.
// Not re-entrant: waiting for a lock you already hold never finishes.

function keyedLock() {
  const tails = new Map(); // key -> promise that settles when the last queued call is over
  return (key, fn) => {
    const result = (tails.get(key) ?? Promise.resolve()).then(() => fn());
    const tail = result.then(() => {}, () => {}).then(() => {
      if (tails.get(key) === tail) tails.delete(key); // idle
    });
    tails.set(key, tail);
    return result;
  };
}

/** One step of a case at a time. */
export const withCaseLock = keyedLock();

/** Around "find or open a case" of a run. */
export const withRunLock = keyedLock();

/** Following the money of a case: events, files and deadlines can all ask for it. */
export const withTraceLock = keyedLock();

const queued = new Map(); // caseId -> promise of the advance that has not started yet

/**
 * withCaseLock that collapses bursts of events. If a call for this case is queued but not yet started, `fn` is not
 * queued again: the caller gets that call's promise (its result or error). The queued call reads the facts when it
 * starts, so it sees everything saved before. Once it has started, the next call is queued anew.
 * Use only for work that rebuilds its input from the DB: the `fn` of a collapsed call never runs.
 */
export function coalesce(caseId, fn) {
  const waiting = queued.get(caseId);
  if (waiting) return waiting;
  const result = withCaseLock(caseId, () => {
    queued.delete(caseId);
    return fn();
  });
  queued.set(caseId, result);
  return result;
}
