import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessIntent } from '../src/services/pipeline/guessIntent.js';

const reading = (more = {}) => ({ intents: ['THEFT'], amounts: [9500], transferRefs: [], summary: 'Not read.', ...more });
const records = (freezes, transfers = []) => ({
  accounts: new Map([['BC-1', { account: { account_id: 'BC-1', freezes }, transfers: [] }]]),
  transfers: new Map(transfers.map((t) => [t.ref, t])),
});
const freeze = (more = {}) => ({ freeze_id: 'FZ-1', account_id: 'BC-1', amount: 9500, status: 'ACTIVE', ...more });
const intent = (...args) => guessIntent(...args).intents[0];

test('the amount they name is frozen in their account: a release request', () => {
  const guessed = guessIntent(reading(), ['BC-1'], records([freeze()]));
  assert.deepEqual(guessed.intents, ['RELEASE']);
  assert.match(guessed.summary, /9,500 taka/);
  assert.equal(intent(reading({ amounts: [9300] }), ['BC-1'], records([freeze()])), 'RELEASE');
});

test('no freeze, another amount, or a freeze that has ended: no change', () => {
  assert.equal(intent(reading(), ['BC-1'], records([])), 'THEFT');
  assert.equal(intent(reading({ amounts: [30000] }), ['BC-1'], records([freeze()])), 'THEFT');
  for (const status of ['LAPSED', 'RELEASED']) assert.equal(intent(reading(), ['BC-1'], records([freeze({ status })])), 'THEFT');
});

test('a freeze in somebody else\'s account says nothing about the caller', () => {
  assert.equal(intent(reading(), ['BC-2'], records([freeze()])), 'THEFT');
});

test('a payment that left their own account is a theft report, also with an equal freeze', () => {
  const left = { ref: 'TX-1', from_account: 'BC-1', to_account: 'NB-9', amount: 9500 };
  assert.equal(intent(reading({ transferRefs: ['TX-1'] }), ['BC-1'], records([freeze()], [left])), 'THEFT');
  const cameIn = { ref: 'TX-2', from_account: 'NB-9', to_account: 'BC-1', amount: 9500 };
  assert.equal(intent(reading({ transferRefs: ['TX-2'] }), ['BC-1'], records([freeze()], [cameIn])), 'RELEASE');
});
