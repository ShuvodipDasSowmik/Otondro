import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseStolen } from '../src/services/pipeline/chooseStolen.js';

const at = (minute) => `2027-03-05T21:${String(minute).padStart(2, '0')}:00+06:00`;
const pay = (ref, amount, minute = 0) => ({ ref, amount, at: at(minute) });
const A = pay('TX-A', 20000, 2);
const B = pay('TX-B', 22000, 4);
const C = pay('TX-C', 18000, 5);

test('more money than the named payment: the missing payments are added', () => {
  assert.deepEqual(chooseStolen({ named: [A], suggestions: [B, C], amounts: [60000] }), { refs: ['TX-A', 'TX-B', 'TX-C'], unsure: null });
});
test('the named payment fits one of the amounts: nothing is added', () => {
  assert.deepEqual(chooseStolen({ named: [A], suggestions: [B], amounts: [200000, 20000] }), { refs: ['TX-A'], unsure: null });
});
test('a payment but no amount: others from the same half hour are added, and we say so', () => {
  const { refs, unsure } = chooseStolen({ named: [A], suggestions: [B, pay('TX-LATE', 9000, 59)], amounts: [] });
  assert.deepEqual(refs, ['TX-A', 'TX-B']);
  assert.ok(unsure);
});
test('only an amount: the payment or the group with that sum', () => {
  assert.deepEqual(chooseStolen({ named: [], suggestions: [B, A, C], amounts: [22000] }).refs, ['TX-B']);
  assert.deepEqual(chooseStolen({ named: [], suggestions: [B, A, C], amounts: [60000] }).refs, ['TX-B', 'TX-A', 'TX-C']);
});
test('no payment and no amount: only when there is no choice', () => {
  assert.deepEqual(chooseStolen({ named: [], suggestions: [A], amounts: [] }).refs, ['TX-A']);
  assert.deepEqual(chooseStolen({ named: [], suggestions: [A, B], amounts: [] }).refs, []);
});
test('an amount that fits nothing is never guessed', () => {
  const named = chooseStolen({ named: [A], suggestions: [B], amounts: [99000] });
  assert.deepEqual(named.refs, ['TX-A']);
  assert.match(named.unsure, /99,000/);
  const none = chooseStolen({ named: [], suggestions: [A, B], amounts: [7000] });
  assert.deepEqual(none.refs, []);
  assert.ok(none.unsure);
});
test('a payment mentioned later counts only if the sum still fits', () => {
  const rent = pay('TX-RENT', 3000);
  const { refs, unsure } = chooseStolen({ named: [A, rent], sure: ['TX-A'], suggestions: [], amounts: [20000, 3000] });
  assert.deepEqual(refs, ['TX-A']);
  assert.match(unsure, /TX-RENT/);
  assert.deepEqual(chooseStolen({ named: [A, B, C], sure: ['TX-A'], suggestions: [], amounts: [20000, 60000] }).refs, ['TX-A', 'TX-B', 'TX-C']);
});
