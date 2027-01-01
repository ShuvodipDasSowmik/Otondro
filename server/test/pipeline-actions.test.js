import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../src/db.js';
import { checkPlan, executePlan, noteFreezeAccepted, onFreezeLapsed, onRuleChange } from '../src/services/pipeline/actions.js';
import { advanceCase } from '../src/services/pipeline/orchestrator.js';
import { caseInNewRun, city } from './support/engine.js';

// ---------- Realistic rule sheets (B1) ----------
const entry = (documentId, evidence, more = {}) => ({
  documentId, evidence, quote: 'q', maxTotal: null, maxPerRequest: null, oneRequestPerAccount: false, approvalAbove: null,
  channel: null, temporaryMinutes: null, kind: null, appliesAbove: null, appliesUpTo: null, ...more,
});
const confirm = (documentId, evidence, maxTotal = null) => ({ documentId, evidence, maxTotal, quote: 'q' });
const sheet = (freeze, confirms = [], release = [{ documentId: 'REL', evidence: ['STATEMENT'], quote: 'q' }]) =>
  ({ freeze, confirm: confirms, release });

const SHEETS = {
  BCB: sheet([entry('BC-M04', ['TRACE'], { oneRequestPerAccount: true, approvalAbove: 100_000 })]),
  DOEL: sheet([entry('DW-C11', ['TRACE'], { maxPerRequest: 50_000 })]),
  NEON: sheet(
    [
      entry('NB-M03', ['TRACE'], { appliesUpTo: 25_000, kind: 'PERMANENT' }),
      entry('NB-C14', ['TRACE', 'STATEMENT'], { appliesAbove: 25_000, temporaryMinutes: 30, kind: 'TEMPORARY' }),
    ],
    [confirm('NB-C14', ['TRACE', 'POLICE_REPORT'])],
  ),
  OHB: sheet([entry('OH-M05', ['TRACE', 'ACCOUNT_CHECK'], { channel: { value: 'NIGHT', from: '23:30', to: '06:00' } })]),
  SKY: sheet([entry('SK-M01', ['TRACE', 'STATEMENT'])]),
};
const PREFIXES = { BCB: 'BC', DOEL: 'DW', NEON: 'NB', OHB: 'OH', SKY: 'SK' };

// ---------- Hand-written case files ----------
const holder = (bankId, stillHere = 500_000, more = {}) => ({
  accountId: `${PREFIXES[bankId]}-1`, bankId, connected: true, stolenArrived: stillHere, stillHere,
  traceRefs: [`TX-${bankId}`], checked: true, risk: {}, ...more,
});
const ev = (id, kind, more = {}) => ({ id, kind, accountId: null, info: null, text: null, ...more });
const caseFile = (more = {}) => ({
  caseId: '00000000-0000-0000-0000-000000000000', now: '2027-01-01T22:00:00+06:00', stolenTotal: 500_000,
  callers: [], holders: Object.keys(SHEETS).map((b) => holder(b)),
  evidence: [ev('ST-1', 'STATEMENT'), ev('F-1', 'POLICE_REPORT'), ev('AP-1', 'APPROVAL')],
  actions: [], freezes: [], releaseTarget: null, ...more,
});

const freeze = (bank, amount, basis, evidence = [`TX-${bank}`], more = {}) =>
  ({ type: 'REQUEST_FREEZE', account_id: `${PREFIXES[bank]}-1`, amount, basis, evidence, ...more });
const planOf = (actions, close = null) => ({
  decision: {
    action: 'FREEZE', reason: 'stolen', confidence: 0.9, documentId: null, evidenceIds: [],
    factorsFor: [], factorsAgainst: [], unsureAbout: [],
  },
  actions: actions.map((action, i) => ({ key: `k${i}`, action })),
  close,
});
const why = (file, action, sheets = SHEETS) => checkPlan(file, planOf([action]), sheets).blocked[0]?.reason ?? null;
const held = (bank, amount, basis, more = {}) =>
  ({ freezeId: 'FZ-1', accountId: `${PREFIXES[bank]}-1`, amount, kind: 'TEMPORARY', status: 'ACTIVE', basis, expiresAt: null, ...more });
const requestOf = (action, status, key = 'old') => ({ key, type: action.type, request: action, status, reason: null });

// ---------- One per rule ----------
test('the basis must be in the sheet of the bank that holds the account', () => {
  const file = caseFile();
  assert.equal(why(file, freeze('BCB', 1000, 'BC-M04')), null);
  assert.match(why(file, freeze('BCB', 1000, 'DW-C11')), /does not allow a freeze at BCB/);
  assert.match(why(file, freeze('BCB', 1000, 'BC-M04'), {}), /no rule sheet/);
  assert.match(why(file, { ...freeze('BCB', 1000, 'BC-M04'), account_id: 'BC-9' }), /no stolen money was traced/);
});

test('an FC-02 basis is blocked at every bank', () => {
  for (const bank of Object.keys(SHEETS)) assert.match(why(caseFile(), freeze(bank, 1000, 'FC-02')), /does not allow/);
});

test('every kind of evidence must be named and must exist', () => {
  const file = caseFile();
  assert.match(why(file, freeze('BCB', 1000, 'BC-M04', [])), /needs TRACE/);
  assert.match(why(file, freeze('BCB', 1000, 'BC-M04', ['TX-DOEL'])), /needs TRACE/); // another account's trace
  assert.match(why(file, freeze('BCB', 1000, 'BC-M04', ['TX-BCB', 'ST-99'])), /ST-99 is not in the case/);
});

test('no more than the stolen money still there, nor than what was stolen', () => {
  assert.match(why(caseFile({ holders: [holder('BCB', 900)] }), freeze('BCB', 1000, 'BC-M04')), /still in the account/);
  assert.match(why(caseFile({ stolenTotal: 900 }), freeze('BCB', 1000, 'BC-M04')), /more than the 900 taka stolen/);
  const file = caseFile({ stolenTotal: 30_000, freezes: [held('SKY', 20_000, 'SK-M01')] });
  assert.match(why(file, freeze('BCB', 20_000, 'BC-M04')), /stolen/);
  // two requests of one plan count together
  const { blocked, plan } = checkPlan(caseFile({ stolenTotal: 30_000 }), planOf([freeze('BCB', 20_000, 'BC-M04'), freeze('DOEL', 20_000, 'DW-C11')]), SHEETS);
  assert.deepEqual([plan.actions.length, blocked.length], [1, 1]);
});

test('per request and total limits', () => {
  assert.match(why(caseFile(), freeze('DOEL', 50_001, 'DW-C11')), /in one request/);
  const capped = { ...SHEETS, DOEL: sheet([entry('DW-C11', ['TRACE'], { maxTotal: 60_000 })]) };
  const file = caseFile({ freezes: [held('DOEL', 50_000, 'DW-C11')] });
  assert.match(why(file, freeze('DOEL', 20_000, 'DW-C11'), capped), /in total/);
});

test('one request per account, unless the first was rejected', () => {
  const first = freeze('BCB', 1000, 'BC-M04');
  assert.match(why(caseFile({ actions: [requestOf(first, 'done')] }), freeze('BCB', 2000, 'BC-M04')), /one request per account/);
  assert.equal(why(caseFile({ actions: [requestOf(first, 'rejected')] }), freeze('BCB', 2000, 'BC-M04')), null);
});

test('no second open request for the same account and amount; a used key is dropped quietly', () => {
  const first = freeze('SKY', 1000, 'SK-M01', ['TX-SKY', 'ST-1']);
  const file = caseFile({ actions: [requestOf(first, 'sent', `${caseFile().caseId}:k0`)] });
  const again = checkPlan(file, planOf([first]), SHEETS);
  assert.deepEqual([again.plan.actions.length, again.blocked.length], [0, 0]);
  assert.match(checkPlan(file, { ...planOf([]), actions: [{ key: 'new', action: first }] }, SHEETS).blocked[0].reason, /still open/);
});

test('a temporary freeze that ends soon can be asked for again', () => {
  const ask = freeze('NEON', 40_000, 'NB-C14', ['TX-NEON', 'ST-1']);
  const file = (expiresAt) => caseFile({ stolenTotal: 40_000, freezes: [held('NEON', 40_000, 'NB-C14', { expiresAt })] });
  assert.equal(why(file('2027-01-01T22:08:00+06:00'), ask), null);
  assert.match(why(file('2027-01-01T22:25:00+06:00'), ask), /still in the account|stolen/);
});

// ---------- One per bank ----------
test('Byte City: above 100,000 an approval is needed', () => {
  assert.equal(why(caseFile(), freeze('BCB', 100_000, 'BC-M04')), null);
  assert.match(why(caseFile(), freeze('BCB', 100_001, 'BC-M04')), /approval/);
  assert.equal(why(caseFile(), freeze('BCB', 100_001, 'BC-M04', ['TX-BCB', 'AP-1'])), null);
});

test('Doel: 50,000 per request, so a larger sum is split', () => {
  const split = planOf([freeze('DOEL', 50_000, 'DW-C11'), freeze('DOEL', 50_000, 'DW-C11'), freeze('DOEL', 10_000, 'DW-C11')]);
  assert.deepEqual(checkPlan(caseFile(), split, SHEETS).blocked, []);
});

test('Neon: up to 25,000 on the trace alone, above it temporary with a statement', () => {
  assert.equal(why(caseFile(), freeze('NEON', 25_000, 'NB-M03')), null);
  assert.match(why(caseFile(), freeze('NEON', 25_001, 'NB-M03')), /only for up to/);
  assert.match(why(caseFile(), freeze('NEON', 25_000, 'NB-C14', ['TX-NEON', 'ST-1'])), /only for more than/);
  assert.match(why(caseFile(), freeze('NEON', 30_000, 'NB-C14')), /needs STATEMENT/);
  assert.equal(why(caseFile(), freeze('NEON', 30_000, 'NB-C14', ['TX-NEON', 'ST-1'])), null);
  // splitting doesn't get around the threshold
  const file = caseFile({ freezes: [held('NEON', 20_000, 'NB-M03', { kind: 'PERMANENT' })] });
  assert.match(why(file, freeze('NEON', 20_000, 'NB-M03')), /only for up to/);
});

test('Old Harbour: trace, account check and the night channel across midnight', () => {
  const at = (time) => caseFile({ now: `2027-01-01T${time}:00+06:00` });
  const plain = freeze('OHB', 1000, 'OH-M05', ['TX-OHB', 'OH-1']);
  const night = { ...plain, channel: 'NIGHT' };
  assert.match(why(at('22:00'), freeze('OHB', 1000, 'OH-M05')), /needs ACCOUNT_CHECK/);
  for (const time of ['23:30', '00:15', '06:00']) {
    assert.equal(why(at(time), night), null, time);
    assert.match(why(at(time), plain), /channel NIGHT/, time);
  }
  for (const time of ['23:29', '06:01', '12:00']) {
    assert.equal(why(at(time), plain), null, time);
    assert.match(why(at(time), night), /not wanted/, time);
  }
});

test('after WRONG_CHANNEL the other choice may be tried', () => {
  const night = freeze('OHB', 1000, 'OH-M05', ['TX-OHB', 'OH-1'], { channel: 'NIGHT' });
  const file = caseFile({ actions: [{ ...requestOf({ ...night, channel: undefined }, 'rejected'), reason: 'WRONG_CHANNEL' }] });
  assert.equal(why(file, night), null); // 22:00, outside the window on our clock
});

test('a freeze under review may be confirmed under the new freeze rule, never under the replaced one', () => {
  // The freeze was made under an older document (DW-C10); the sheet's current rule is DW-C11.
  const file = (status) => caseFile({ freezes: [held('DOEL', 1000, 'DW-C10', { kind: 'PERMANENT', status })] });
  const action = { type: 'CONFIRM_FREEZE', freeze_id: 'FZ-1', basis: 'DW-C11', evidence: ['TX-DOEL'] };
  assert.equal(why(file('UNDER_REVIEW'), action), null);
  assert.match(why(file('ACTIVE'), action), /already permanent/);
  // Seen in test-8: confirming under the replaced document is refused by the bank, so we block it first.
  assert.match(why(file('UNDER_REVIEW'), { ...action, basis: 'DW-C10' }), /was replaced/);
});

test('Skyline: trace and statement', () => {
  assert.match(why(caseFile(), freeze('SKY', 1000, 'SK-M01')), /needs STATEMENT/);
  assert.equal(why(caseFile(), freeze('SKY', 1000, 'SK-M01', ['TX-SKY', 'ST-1'])), null);
});

// ---------- Confirm, release, the rest ----------
test('a confirmation needs the confirm rule of the bank and its proof', () => {
  const file = caseFile({ freezes: [held('NEON', 30_000, 'NB-C14')] });
  const action = { type: 'CONFIRM_FREEZE', freeze_id: 'FZ-1', basis: 'NB-C14', evidence: ['TX-NEON', 'F-1'] };
  assert.equal(why(file, action), null);
  assert.match(why(file, { ...action, evidence: ['TX-NEON'] }), /needs POLICE_REPORT/);
  assert.match(why(file, { ...action, basis: 'NB-M03' }), /does not allow a confirmation/);
  assert.match(why(file, { ...action, freeze_id: 'FZ-9' }), /no such freeze/);
});

test('a release needs the proof and the owner, or a code and recent activity without a fresh SIM change', () => {
  const action = { type: 'RELEASE_FREEZE', freeze_id: 'FZ-1', reason: 'salary', evidence: ['ST-1'] };
  const codes = [ev('ST-2', 'STATEMENT', { info: 'ONE_TIME_CODE' }), ev('ST-3', 'STATEMENT', { info: 'RECENT_ACTIVITY' })];
  const file = ({ owns = false, extra = [], sim } = {}) => caseFile({
    freezes: [held('BCB', 1000, 'BC-M04')],
    holders: [holder('BCB', 1000, { risk: sim === undefined ? {} : { simChangedHoursAgo: sim } })],
    callers: [{ ownsAccount: owns, accounts: owns ? ['BC-1'] : ['BC-7'] }],
    evidence: [ev('ST-1', 'STATEMENT'), ...extra],
  });
  assert.equal(why(file({ owns: true }), action), null);
  assert.equal(why(file({ owns: true, sim: 5 }), action), null);
  assert.match(why(file(), action), /not shown/);
  assert.match(why(file({ extra: [codes[0]] }), action), /not shown/);
  assert.equal(why(file({ extra: codes }), action), null);
  assert.equal(why(file({ extra: codes, sim: 72 }), action), null);
  assert.match(why(file({ extra: codes, sim: 71 }), action), /SIM changed/);
  assert.match(why(file({ owns: true }), { ...action, evidence: [] }), /needs STATEMENT/);
});

test('other actions must be well formed; a closing needs a valid outcome and, if recovered, a freeze', () => {
  assert.equal(why(caseFile(), { type: 'ASK_CALLER', info: 'POLICE_REPORT' }), null);
  assert.match(why(caseFile(), { type: 'ASK_CALLER', info: 'PIN' }), /well formed/);
  assert.match(why(caseFile(), { type: 'WATCH_ACCOUNT', account_id: 'BC-1', minutes: 60 }), /well formed/);
  assert.match(why(caseFile(), { type: 'DELETE_ACCOUNT' }), /well formed/);
  const close = (outcome) => ({ outcome, messageToCaller: 'm', reportToBank: 'r', evidence: [] });
  assert.equal(checkPlan(caseFile(), planOf([], close('LOST')), SHEETS).plan.close.outcome, 'LOST');
  assert.equal(checkPlan(caseFile(), planOf([], close('DONE')), SHEETS).plan.close, null);
  assert.match(checkPlan(caseFile(), planOf([], close('RECOVERED')), SHEETS).blocked[0].reason, /needs a freeze/);
  const frozen = caseFile({ freezes: [held('BCB', 1000, 'BC-M04')] });
  assert.ok(checkPlan(frozen, planOf([], close('RECOVERED')), SHEETS).plan.close);
});

// ---------- Carrying out ----------
const stepsOf = async (caseId) => (await query('SELECT * FROM case_steps WHERE case_id = $1 ORDER BY id', [caseId])).rows;
const live = async () => {
  const made = await caseInNewRun();
  return { ...made, file: caseFile({ caseId: made.caseId, runPk: made.runPk }) };
};

test('executePlan: blocked proposals become steps, an unchanged decision is recorded once, nothing is sent twice', async () => {
  const { caseId, file } = await live();
  const plan = planOf([freeze('NEON', 1000, 'NB-M03'), freeze('BCB', 1000, 'FC-02'), { type: 'WATCH_ACCOUNT', account_id: 'NB-1', minutes: 10 }]);
  const checked = checkPlan(file, plan, SHEETS);
  const before = city.actionPosts('REQUEST_FREEZE').length;
  await executePlan(file, checked.plan, checked.blocked);
  await executePlan(file, checked.plan, checked.blocked);
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, before + 1);
  const ai = (await stepsOf(caseId)).filter((s) => s.actor === 'ai');
  assert.deepEqual(ai.map((s) => s.title), ['FREEZE', 'AI proposed REQUEST_FREEZE 1,000 taka in BC-1 → blocked: FC-02 does not allow a freeze at BCB']);
  assert.equal(ai[1].data.blocked, true);

  // without the marker in cases.judgement, the last decision step is compared
  await query('UPDATE cases SET judgement = NULL WHERE id = $1', [caseId]);
  await executePlan(file, { ...checked.plan, decision: { ...checked.plan.decision, confidence: 0.95 } });
  await executePlan(file, { ...checked.plan, decision: { ...checked.plan.decision, action: 'WAIT' } });
  assert.deepEqual((await stepsOf(caseId)).filter((s) => s.actor === 'ai' && !s.data.blocked).map((s) => s.title), ['FREEZE', 'WAIT']);
});

test('executePlan closes the case; advanceCase then leaves it alone', async () => {
  const { caseId, file } = await live();
  await executePlan(file, planOf([], { outcome: 'LOST', messageToCaller: 'm', reportToBank: 'r', evidence: [] }));
  const { rows } = await query('SELECT status, outcome FROM cases WHERE id = $1', [caseId]);
  assert.deepEqual(rows[0], { status: 'closed', outcome: 'LOST' });
  const count = (await stepsOf(caseId)).length;
  await advanceCase(caseId);
  assert.equal((await stepsOf(caseId)).length, count);
});

test('an accepted temporary freeze gets its end time, and a renewal moves it', async () => {
  const { caseId, runPk, file } = await live();
  await query(
    `INSERT INTO freezes (run_pk, case_id, bank_id, account_id, amount, kind, status, basis, city_freeze_id)
     VALUES ($1, $2, 'NEON', 'NB-1', 30000, 'TEMPORARY', 'ACTIVE', 'NB-C14', 'FZ-T')`,
    [runPk, caseId],
  );
  const accepted = (key, readyAt) => query(
    `INSERT INTO actions (run_pk, case_id, idempotency_key, type, request, status, ready_at, result)
     VALUES ($1, $2, $3, 'REQUEST_FREEZE', '{}', 'done', $4, '{"status":"ACCEPTED","freeze_id":"FZ-T"}')`,
    [runPk, caseId, key, readyAt],
  );
  const ends = async () => (await query("SELECT expires_city_at FROM freezes WHERE city_freeze_id = 'FZ-T' AND case_id = $1", [caseId])).rows[0].expires_city_at;
  file.freezes = [held('NEON', 30_000, 'NB-C14', { freezeId: 'FZ-T' })];
  await accepted(`${caseId}:a`, '2027-01-01T23:50:00+06:00');
  await noteFreezeAccepted(file, SHEETS);
  assert.equal(await ends(), '2027-01-02T00:20:00+06:00');
  assert.equal(file.freezes[0].expiresAt, '2027-01-02T00:20:00+06:00');
  await accepted(`${caseId}:b`, '2027-01-02T00:12:00+06:00');
  await noteFreezeAccepted(file, SHEETS);
  assert.equal(await ends(), '2027-01-02T00:42:00+06:00');
});

test('a lapsed freeze advances its case', async () => {
  assert.equal(await onFreezeLapsed({}, { caseId: 'c' }), 'c');
  assert.equal(await onFreezeLapsed({}, { caseId: null }), null);
});

test('a rule change marks each open case with a freeze under review, once', async () => {
  const { caseId, runPk } = await live();
  await query("UPDATE cases SET banks = '{NEON}' WHERE id = $1", [caseId]);
  await query(
    `INSERT INTO freezes (run_pk, case_id, bank_id, account_id, amount, status) VALUES ($1, $2, 'NEON', 'NB-1', 10, 'UNDER_REVIEW')`,
    [runPk, caseId],
  );
  await query(
    `INSERT INTO documents (id, run_pk, bank_id, status, prepared_at) VALUES ('NB-C99', $1, 'NEON', 'current', now())`,
    [runPk],
  );
  const event = { bank: 'NEON', withdrawn: 'NB-C14', document: { id: 'NB-C99', issuer: 'NEON', title: 't' }, freezes_under_review: ['FZ-1'] };
  await onRuleChange(event, { runPk });
  await onRuleChange(event, { runPk });
  const steps = (await stepsOf(caseId)).filter((s) => s.title === 'Checking the freeze again under NB-C99');
  assert.equal(steps.length, 1);
});
