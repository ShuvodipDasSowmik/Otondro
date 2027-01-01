import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pool } from '../src/db.js';
import { withCaseLock, withRunLock } from '../src/services/pipeline/locks.js';
import { registerPipeline } from '../src/services/pipeline/index.js';
import { CaseFile, Plan, Reading } from '../src/services/pipeline/types.js';
import { z } from 'zod';

after(() => pool.end());

test('the same lock waits, other locks do not, and a failure frees it', async () => {
  const order = [];
  const slow = withCaseLock('a', async () => { await sleep(30); order.push('first'); throw new Error('no'); });
  const next = withCaseLock('a', async () => order.push('second'));
  const other = withRunLock('a', async () => order.push('other'));
  await assert.rejects(slow);
  await Promise.all([next, other]);
  assert.deepEqual(order, ['other', 'first', 'second']);
});

test('the pipeline connects to the worker, and the contract can be used for AI answers', () => {
  registerPipeline();
  for (const schema of [Reading, CaseFile, Plan]) assert.ok(z.toJSONSchema(schema).properties);
});
