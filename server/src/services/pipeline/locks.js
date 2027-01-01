// One after the other, inside this process (only one backend runs at a time). Never ask for the same lock twice
// in one call: it would wait for itself.
const last = new Map(); // key -> promise of the newest holder

function withLock(key, fn) {
  const result = (last.get(key) ?? Promise.resolve()).then(fn);
  const done = result.then(() => {}, () => {});
  last.set(key, done);
  done.then(() => {
    if (last.get(key) === done) last.delete(key);
  });
  return result;
}

// Deciding: the deadline check and rule changes run outside the worker's case lanes.
export const withCaseLock = (caseId, fn) => withLock(`case:${caseId}`, fn);
// Finding or opening a case: two callers can report one theft at the same moment.
export const withRunLock = (runPk, fn) => withLock(`run:${runPk}`, fn);
// Following the money: an event and a file that was just read can both start it.
export const withTraceLock = (caseId, fn) => withLock(`trace:${caseId}`, fn);
