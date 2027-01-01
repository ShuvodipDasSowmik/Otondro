import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../src/db.js';
import * as records from '../src/services/caseRecords.js';
import { cityNow, realMsUntil, setClock } from '../src/services/cityClock.js';
import { costUsd } from '../src/services/llmCosts.js';
import { caseInNewRun } from './support/engine.js';

test('the cost of a case is one number, with the calls made before it opened', async () => {
  const { runPk, caseId } = await caseInNewRun();
  const early = await records.recordLlmCall({ runPk, stage: 'read', model: 'gemini-3.5-flash-lite', tokensIn: 1_000_000, tokensOut: 0 });
  await records.attachLlmCalls([early.id], caseId);
  await records.attachLlmCalls([early.id], caseId); // no double counting
  await records.recordLlmCall({ runPk, caseId, stage: 'judge', model: 'gemini-pro-latest', tokensIn: 0, tokensOut: 1_000_000 });
  const { rows } = await query('SELECT cost_usd FROM cases WHERE id = $1', [caseId]);
  assert.equal(Number(rows[0].cost_usd), 12.3);
  assert.equal(costUsd('gemini-3.1-pro-preview', 300_000, 0), 1.2);
});

test('a decision keeps its reasons and doubts, without phone numbers', async () => {
  const { caseId } = await caseInNewRun();
  await records.recordDecision(caseId, {
    action: 'Ask for more', reason: 'Caller at 01712345678 gave no proof', confidence: 0.4, documentId: 'DOC-1',
    evidenceIds: ['TX-1'], factorsFor: ['new account'], factorsAgainst: ['salary'], unsureAbout: ['who owns NB-4471'], bankId: 'NEON',
  });
  const step = (await query("SELECT * FROM case_steps WHERE case_id = $1 AND actor = 'ai'", [caseId])).rows[0];
  assert.ok(step.unsure && !step.detail.includes('01712345678'));
  assert.deepEqual(step.data, { factorsFor: ['new account'], factorsAgainst: ['salary'], unsureAbout: ['who owns NB-4471'], bankId: 'NEON' });
  const row = (await query('SELECT flags, unsure_about FROM cases WHERE id = $1', [caseId])).rows[0];
  assert.deepEqual(row, { flags: ['unsure'], unsure_about: ['who owns NB-4471'] });
});

test('city time', () => {
  setClock('run', { at: '2027-01-01T23:59:00+06:00', secondsPerMinute: 9 }, Date.now() - 18_000);
  assert.equal(cityNow('run'), '2027-01-02T00:01:00+06:00');
  assert.ok(Math.abs(realMsUntil('run', '2027-01-02T00:03:00+06:00') - 18_000) < 50);
  assert.equal(cityNow('unknown'), null);
});
