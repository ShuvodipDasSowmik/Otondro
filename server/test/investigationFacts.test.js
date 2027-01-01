import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CaseFile } from '../src/services/pipeline/types.js';
import { toInvestigation } from '../src/services/investigationFacts.js';

const at = '2027-01-01T23:00:00+06:00';
const facts = {
  accountAgeDays: 400, simChangedHoursAgo: null, newPayers: 1, movedOutWithinMinutes: null, dealtBefore: false,
  memos: ['call 01712345678'], regularIncome: [],
};
const account = (accountId, bankId, more = {}) => ({
  accountId, bankId, connected: true, received: 500, stolenLeft: 500, freezeLimit: 500, traceRange: { low: 400, high: 500 },
  involvement: 'likely', shop: 'no', evidenceIds: ['TX-2'], facts, factorsFor: [{ code: 'NEW_SENDER', text: 'New sender.' }],
  factorsAgainst: [], unsureAbout: [], ...more,
});
const edge = (ref, from, to, amount) => ({ ref, from, to, amount, stolenAmount: amount, at });
const answer = (more = {}) => ({
  methodVersion: 'test', theft: { amount: 1000, cashedOut: 0 }, accounts: [], assessed: [], suggestions: [], notFound: [], complete: true,
  moneyMap: { nodes: [], edges: [edge('TX-1', 'BC-1', 'BC-2', 1000), edge('TX-2', 'BC-2', 'DW-3', 500)] }, ...more,
});

test('holders fit the case file, wallets first', () => {
  const result = toInvestigation(answer({ accounts: [account('NB-4', 'NEON', { stolenLeft: 900 }), account('DW-3', 'DOEL')] }), ['TX-1']);
  CaseFile.shape.holders.parse(result.holders);
  CaseFile.shape.stolenTransfers.parse(result.stolenTransfers);
  assert.deepEqual(result.holders.map((h) => h.accountId), ['DW-3', 'NB-4']);
  assert.deepEqual(result.stolenTransfers.map((t) => t.ref), ['TX-1']);
  assert.equal(result.hops.length, 2);
  assert.deepEqual(result.holders[0].risk.signsOfInvolvement, ['New sender.']);
});

test('a phone number in a memo is masked', () => {
  const [holder] = toInvestigation(answer({ accounts: [account('DW-3', 'DOEL')] }), ['TX-1']).holders;
  assert.doesNotMatch(JSON.stringify(holder), /01712345678/);
});

test('an honest shop is left out when the thief shopped there, and kept when the caller accuses it', () => {
  const shops = [account('BC-2', 'BCB', { shop: 'yes' }), account('DW-3', 'DOEL', { shop: 'yes' })];
  assert.deepEqual(toInvestigation(answer({ accounts: shops }), ['TX-1']).holders.map((h) => h.accountId), ['BC-2']);
});

test('a release request gives facts about the frozen payment', () => {
  const assessed = [{ ref: 'TX-9', accountId: 'NB-4', facts, involvement: 'unlikely', factorsFor: [], factorsAgainst: [{ text: 'Regular.' }], unsureAbout: [] }];
  const { releaseFacts } = toInvestigation(answer({ assessed }), []);
  assert.equal(releaseFacts.traceRef, 'TX-9');
  assert.deepEqual(releaseFacts.facts.signsOfInnocence, ['Regular.']);
});
