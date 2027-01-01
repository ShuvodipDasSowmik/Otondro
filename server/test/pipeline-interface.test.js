import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerPipeline } from '../src/services/pipeline/index.js';
import { coalesce, withCaseLock } from '../src/services/pipeline/locks.js';
import { decide } from '../src/services/pipeline/decide.js';
import { readMessage } from '../src/services/pipeline/readMessage.js';
import { CaseFile, keys, Plan, Reading } from '../src/services/pipeline/types.js';

const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

test('a minimal CaseFile, and the stubs give a valid Reading and WAIT Plan', async () => {
  const file = {
    caseId: 'c1', runPk: 'r1', runId: 'R-1', now: '2027-01-01T10:00', runEndsAt: null, kind: 'UNKNOWN', callers: [],
    victim: { name: null, accountId: null }, stolenTransfers: [], stolenTotal: 0, holders: [], cashedOut: 0,
    releaseTarget: null, evidence: [], asked: [], actions: [], freezes: [], linkedCases: [], corrections: [],
    deadlines: [], costUsd: 0,
  };
  CaseFile.parse(file);
  assert.equal(Plan.parse(await decide(file)).decision.action, 'WAIT');
  Reading.parse((await readMessage({}, {})).reading);
});

test('action keys', () => {
  assert.equal(keys.watch('NB-4471', 1), 'watch:NB-4471:1');
  assert.equal(keys.ask('POLICE_REPORT', 'M-1'), 'ask:POLICE_REPORT:M-1');
  assert.equal(keys.freeze('NB-4471', 2), 'freeze:NB-4471:2');
  assert.equal(keys.escalate('NB-4471', 1), 'escalate:NB-4471:1');
  assert.equal(keys.confirm('FZ-1', 'NB-M03'), 'confirm:FZ-1:NB-M03');
  assert.equal(keys.release('FZ-1'), 'release:FZ-1');
});

test('the case lock serialises and is released after an error', async () => {
  const log = [];
  const first = withCaseLock('a', async () => {
    log.push('1 in');
    await pause();
    log.push('1 out');
    throw new Error('boom');
  });
  const second = withCaseLock('a', () => log.push('2 in'));
  await assert.rejects(first, /boom/);
  await second;
  assert.deepEqual(log, ['1 in', '1 out', '2 in']);
});

test('coalesce queues one step at most', async () => {
  let runs = 0;
  let release;
  const running = coalesce('b', () => new Promise((resolve) => { runs += 1; release = resolve; }));
  await pause(); // the first one has started
  const step = async () => { runs += 1; };
  const queued = coalesce('b', step);
  assert.equal(coalesce('b', step), queued);
  release();
  await Promise.all([running, queued]);
  assert.equal(runs, 2);
});

test('registerPipeline twice does not throw', () => {
  registerPipeline();
  registerPipeline();
});
