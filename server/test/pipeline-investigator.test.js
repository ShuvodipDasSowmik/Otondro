import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { pool, query } from '../src/db.js';
import { setClock } from '../src/services/cityClock.js';
import { startAction } from '../src/services/cityActions.js';
import { storeEvent } from '../src/services/events.js';
import { onEvent, startWorker, stopWorker, wake } from '../src/services/eventWorker.js';
import { buildCaseFile } from '../src/services/pipeline/caseFile.js';
import { checkDeadlines } from '../src/services/pipeline/deadlines.js';
import { intakeMessage, onCallerUpdate, onInvestigationResult } from '../src/services/pipeline/intake.js';
import { forgetRecords, traceIfStale } from '../src/services/pipeline/traceMoney.js';
import { startFakeCity } from './support/fakeCity.js';
import { addAccount, aiCalls, at, casesOf, ml, pay, pdfOf, readings, startTown, stopTown } from './support/town.js';
import { until } from './support/wait.js';

const city = await startFakeCity();
before(async () => {
  await startTown();
  onEvent('MESSAGE', intakeMessage);
  onEvent('CALLER_UPDATE', onCallerUpdate);
  onEvent('TRANSFER_SEEN', onInvestigationResult);
  onEvent('ACTION_RESULT', onInvestigationResult);
  await startWorker();
});
after(async () => {
  await stopWorker();
  await stopTown();
  await city.stop();
  await pool.end();
});

// A new run with a victim (BC-1), a second victim (DW-2), two receivers and a shop.
let runId;
let runPk;
let n;
let run = 500;
beforeEach(() => {
  runId = `R-${run++}`;
  n = 0;
  ml.down = false;
  city.accounts.clear();
  city.transfers.clear();
  for (const id of ['BC-1', 'DW-2', 'NB-3', 'OH-4', 'DW-9']) addAccount(city, id);
  addAccount(city, 'BC-5', { type: 'BUSINESS' });
});
async function send(event) {
  const stored = await storeEvent({ run_id: runId, n: ++n, at: at(20), ...event });
  runPk = stored.run_pk;
  setClock(runPk, { at: event.at ?? at(20), secondsPerMinute: 600 }); // stands almost still
  wake();
  const number = n;
  return until(async () => {
    const { rows } = await query('SELECT status, error FROM events WHERE run_pk = $1 AND n = $2', [runPk, number]);
    if (rows[0].status === 'failed') throw new Error(rows[0].error);
    return ['done', 'skipped'].includes(rows[0].status);
  }, `event ${number}`);
}
const writes = (id, text, { name = 'Salma Akter', accounts = ['BC-1'], ref = null, bank = 'BCB', attachments = [] } = {}) =>
  send({ kind: 'MESSAGE', id: `${runId}-${id}`, bank, customer: { id: name, name, accounts }, text, transfer_ref: ref, attachments });
const actionsOf = async (caseId, type) =>
  (await query('SELECT * FROM actions WHERE case_id = $1 AND type = $2 ORDER BY created_at', [caseId, type])).rows;

test('a theft becomes one case with the trail, one question and one watch', async () => {
  pay(city, 'TX-1000', 'BC-1', 'NB-3', 40000, 1);
  pay(city, 'TX-1001', 'NB-3', 'OH-4', 25000, 4);
  pay(city, 'TX-1002', 'NB-3', 'CASH', 15000, 9);
  await writes('a', '40 hajar taka nai', { ref: 'TX-1000' });
  const [row, ...others] = await casesOf(runPk);
  assert.equal(others.length, 0);
  const file = await buildCaseFile(row.id);
  assert.deepEqual([file.kind, file.stolenTotal, file.cashedOut, file.victim], ['THEFT', 40000, 15000, { name: 'Salma Akter', accountId: 'BC-1' }]);
  assert.deepEqual(file.holders.map((h) => [h.accountId, h.stolenArrived, h.stillHere]), [['NB-3', 40000, 0], ['OH-4', 25000, 25000]]);
  assert.deepEqual(file.holders[0].risk, {
    accountAgeDays: 13, simChangedHoursAgo: null, newPayers: 1, movedOutWithinMinutes: 3, dealtBefore: false, memos: [],
    shop: 'no', involvement: 'likely', factorsFor: [{ code: 'NEW_SENDER', text: 'Never paid before.' }], factorsAgainst: [],
  });
  assert.equal(file.callers[0].ownsAccount, true);
  assert.deepEqual(file.evidence.filter((e) => e.kind === 'TRACE').map((e) => e.id), ['TX-1000', 'TX-1001']);
  assert.ok(file.evidence.some((e) => e.kind === 'ACCOUNT_CHECK' && e.id === 'OH-4'));
  assert.deepEqual((await actionsOf(row.id, 'ASK_CALLER')).map((a) => a.request.info), ['HOW_IT_HAPPENED']);
  assert.deepEqual((await actionsOf(row.id, 'WATCH_ACCOUNT')).map((a) => a.request.account_id), ['OH-4']);
  assert.deepEqual([row.amount_at_stake, row.banks], [40000, ['BCB', 'NEON', 'OHB']]);
  assert.ok(Number(row.cost_usd) > 0, 'the reading is paid by the case');
  assert.doesNotMatch(JSON.stringify(row.investigation), /Secret Owner|555555/);
  forgetRecords(row.id); // as after a restart
  assert.deepEqual({ ...(await buildCaseFile(row.id)), now: '' }, { ...file, now: '' });
});

test('handling a message twice changes nothing', async () => {
  pay(city, 'TX-1100', 'BC-1', 'NB-3', 9000, 1);
  await writes('a', '9000 taka', { ref: 'TX-1100' });
  const before = aiCalls;
  const [row] = await casesOf(runPk);
  const { rows } = await query(`SELECT payload FROM events WHERE run_pk = $1 AND kind = 'MESSAGE'`, [runPk]);
  await intakeMessage(rows[0].payload, { runPk, runId, caseId: row.id });
  assert.equal((await casesOf(runPk)).length, 1);
  assert.equal(aiCalls, before);
  assert.deepEqual([(await actionsOf(row.id, 'ASK_CALLER')).length, (await actionsOf(row.id, 'WATCH_ACCOUNT')).length], [1, 1]);
});

test('a question opens no case', async () => {
  readings.set('khola kokhon?', { intents: ['QUESTION'] });
  await writes('a', 'khola kokhon?');
  assert.equal((await casesOf(runPk)).length, 0);
});

test('payments the victim did not name are found by the amount', async () => {
  pay(city, 'TX-1200', 'BC-1', 'NB-3', 20000, 1);
  pay(city, 'TX-1201', 'BC-1', 'OH-4', 22000, 2);
  pay(city, 'TX-1202', 'BC-1', 'DW-9', 18000, 3);
  await writes('a', '60 hajar taka sob gese', { ref: 'TX-1200' });
  const file = await buildCaseFile((await casesOf(runPk))[0].id);
  assert.equal(file.stolenTotal, 60000);
  assert.deepEqual(file.holders.map((h) => h.accountId).sort(), ['DW-9', 'NB-3', 'OH-4']);
});

for (const sonFirst of [false, true]) {
  test(`a son and his mother share one case, ${sonFirst ? 'he' : 'she'} writes first`, async () => {
    pay(city, 'TX-1300', 'BC-1', 'NB-3', 85000, 1);
    const text = 'ammur 85000 churi hoise, uni Salma Akhtar';
    readings.set(text, { victimName: 'Salma Akhtar', aboutSomeoneElse: true });
    const son = () => writes('son', text, { name: 'Rafi', accounts: ['DW-2'], bank: 'DOEL' });
    const mother = () => writes('mother', '85 hajar taka nai', { ref: 'TX-1300' });
    await (sonFirst ? son : mother)();
    await (sonFirst ? mother : son)();
    const [row, ...others] = await casesOf(runPk);
    assert.equal(others.length, 0);
    const file = await buildCaseFile(row.id);
    assert.deepEqual([file.stolenTotal, file.victim.accountId, file.callers.length], [85000, 'BC-1', 2]);
    assert.deepEqual(file.callers.map((c) => c.ownsAccount).sort(), [false, true]);
    assert.deepEqual(file.holders.map((h) => h.accountId), ['NB-3']);
  });
}

test('two reports of one theft at the same moment open one case', async () => {
  pay(city, 'TX-1400', 'BC-1', 'NB-3', 30000, 1);
  await Promise.all([writes('a', '30 hajar taka', { ref: 'TX-1400' }), writes('b', 'amar 30000!!', { ref: 'TX-1400' })]);
  assert.equal((await casesOf(runPk)).length, 1);
});

test('two victims of one thief: two cases, connected', async () => {
  pay(city, 'TX-1500', 'BC-1', 'NB-3', 30000, 1);
  pay(city, 'TX-1501', 'DW-2', 'NB-3', 30000, 2);
  await writes('a', '30 hajar', { ref: 'TX-1500' });
  await writes('b', '30 hajar', { ref: 'TX-1501', name: 'Jamal Uddin', accounts: ['DW-2'], bank: 'DOEL' });
  const rows = await casesOf(runPk);
  assert.equal(rows.length, 2);
  assert.deepEqual((await buildCaseFile(rows[0].id)).linkedCases, [{ caseId: rows[1].id, accountId: 'NB-3', kind: 'THEFT', outcome: null }]);
  assert.ok(rows.every((c) => c.flags.includes('linked')));
});

test('a shop connects nobody and is not watched', async () => {
  pay(city, 'TX-1600', 'BC-1', 'BC-5', 8000, 1);
  pay(city, 'TX-1601', 'DW-2', 'BC-5', 7000, 2);
  await writes('a', '8000 taka', { ref: 'TX-1600' });
  await writes('b', '7000 taka', { ref: 'TX-1601', name: 'Jamal Uddin', accounts: ['DW-2'] });
  const rows = await casesOf(runPk);
  assert.deepEqual((await buildCaseFile(rows[0].id)).linkedCases, []);
  assert.equal((await actionsOf(rows[0].id, 'WATCH_ACCOUNT')).length, 0);
});

test('a second message after the case was closed is a new case that says so', async () => {
  pay(city, 'TX-1700', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar', { ref: 'TX-1700' });
  const [first] = await casesOf(runPk);
  await query(`UPDATE cases SET status = 'closed' WHERE id = $1`, [first.id]);
  await writes('b', 'amar 30 hajar?', { ref: 'TX-1700' });
  const [, second] = await casesOf(runPk);
  assert.equal((await buildCaseFile(second.id)).duplicateOf, first.id);
});

test('a release request shows the frozen payment and how usual it is', async () => {
  const freeze = { freeze_id: 'FZ-9', account_id: 'BC-1', amount: 8000, kind: 'PERMANENT', basis: 'DOC', status: 'ACTIVE' };
  city.accounts.get('BC-1').account.freezes = [freeze];
  pay(city, 'TX-1800', 'OH-4', 'BC-1', 8000, -40000, 'tuition');
  pay(city, 'TX-1801', 'OH-4', 'BC-1', 8000, -60, 'tuition');
  readings.set('amar 8,000 taka charen', { intents: ['RELEASE'] });
  await writes('a', 'amar 8,000 taka charen');
  const [row] = await casesOf(runPk);
  const file = await buildCaseFile(row.id);
  assert.equal(file.kind, 'RELEASE_REQUEST');
  assert.deepEqual([file.releaseTarget.freezeId, file.releaseTarget.traceRef, file.releaseTarget.facts.involvement, file.releaseTarget.facts.memo], ['FZ-9', 'TX-1801', 'unlikely', 'tuition']);
  assert.equal(file.callers[0].ownsAccount, true);
  assert.deepEqual((await actionsOf(row.id, 'ASK_CALLER')).map((a) => a.request.info), ['SOURCE_OF_MONEY']);
});

test('when watched money moves, only that account is read again', async () => {
  pay(city, 'TX-1900', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar', { ref: 'TX-1900' });
  const [row] = await casesOf(runPk);
  const [watch] = await actionsOf(row.id, 'WATCH_ACCOUNT');
  pay(city, 'TX-1901', 'NB-3', 'OH-4', 30000, 21);
  const before = city.requests.length;
  await send({
    kind: 'TRANSFER_SEEN', at: at(21), action_id: watch.city_action_id, account_id: 'NB-3',
    transfer: { ref: 'TX-1901', at: at(21), dir: 'OUT', amount: 30000, other: 'OH-4', other_bank: 'OHB', memo: '' },
  });
  const read = city.requests.slice(before).map((r) => r.path.split('/').slice(4, 6).join('/')).filter((p) => p.startsWith('accounts/'));
  assert.deepEqual([...new Set(read)].sort(), ['accounts/NB-3', 'accounts/OH-4']);
  const file = await buildCaseFile(row.id);
  assert.deepEqual(file.holders.map((h) => [h.accountId, h.stillHere]), [['NB-3', 0], ['OH-4', 30000]]);
  assert.deepEqual((await actionsOf(row.id, 'WATCH_ACCOUNT')).map((a) => a.request.account_id), ['NB-3', 'OH-4']);
});

test('a freeze that is on its way lowers the limit, and is counted once after its result', async () => {
  pay(city, 'TX-2000', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar', { ref: 'TX-2000' });
  const [row] = await casesOf(runPk);
  const freeze = { type: 'REQUEST_FREEZE', account_id: 'NB-3', amount: 20000, basis: 'DOC', evidence: ['TX-2000'] };
  const action = await startAction(row.id, freeze, 'freeze:NB-3:1');
  assert.equal((await buildCaseFile(row.id)).holders[0].freezeLimit, 10000);
  await send({ kind: 'ACTION_RESULT', action_id: action.city_action_id, result: { status: 'ACCEPTED', freeze_id: `FZ-${runId}`, kind: 'PERMANENT' } });
  assert.equal((await buildCaseFile(row.id)).holders[0].freezeLimit, 10000);
});

test('an answer counts as evidence once, and a payment named in it is traced', async () => {
  pay(city, 'TX-2100', 'BC-1', 'NB-3', 3000, 1);
  await writes('a', 'taka nai, ki korbo');
  const [row] = await casesOf(runPk);
  assert.ok((await buildCaseFile(row.id)).unsureAbout.length);
  const update = { kind: 'CALLER_UPDATE', message_id: `${runId}-a`, info: 'TRANSACTION_ID', evidence_id: 'ST-7', text: 'TX-2100 eta', attachments: [] };
  await send(update);
  await send(update);
  const file = await buildCaseFile(row.id);
  assert.deepEqual(file.evidence.filter((e) => e.kind === 'STATEMENT').map((e) => e.id), ['ST-7']);
  assert.deepEqual(file.stolenTransfers.map((t) => t.ref), ['TX-2100']);
});

test('without the tracing service the case stays open and unsure, and is traced later', async () => {
  pay(city, 'TX-2200', 'BC-1', 'NB-3', 30000, 1);
  ml.down = true;
  await writes('a', '30 hajar', { ref: 'TX-2200' });
  const [row] = await casesOf(runPk);
  const unsure = await buildCaseFile(row.id);
  assert.deepEqual([unsure.holders, unsure.unsureAbout.length], [[], 1]);
  ml.down = false;
  await checkDeadlines({ id: runPk });
  const file = await buildCaseFile(row.id);
  assert.deepEqual([file.holders[0].stillHere, file.unsureAbout], [30000, []]);
});

test('a question without an answer has a deadline', async () => {
  pay(city, 'TX-2300', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar', { ref: 'TX-2300' });
  const [row] = await casesOf(runPk);
  await query(`UPDATE actions SET ready_at = $2 WHERE case_id = $1 AND type = 'ASK_CALLER'`, [row.id, at(25)]);
  const passedAt = async (minute) => {
    setClock(runPk, { at: at(minute), secondsPerMinute: 600 });
    return (await buildCaseFile(row.id)).deadlines.filter((d) => d.passed).map((d) => d.kind);
  };
  assert.deepEqual(await passedAt(25), []);
  assert.deepEqual(await passedAt(27), ['ANSWER']);
});

const pdf = (id) => ({ id, name: `${id}.pdf`, content_type: 'application/pdf', url: '' });
const report = (amount, ref) => pdfOf([
  'Dhanmondi Police Station. General Diary copy.', 'The complainant reports money taken by a caller who lied.', `Transaction ${ref}, amount ${amount} Tk.`,
]);

test('a police report counts only if it names the stolen payment with the right amount', async () => {
  pay(city, 'TX-2400', 'BC-1', 'NB-3', 30000, 1);
  city.files.set('F-71', report('30,000', 'TX-2400')).set('F-72', report('90,000', 'TX-2400'));
  await writes('a', '30 hajar', { ref: 'TX-2400', attachments: [pdf('F-71'), pdf('F-72')] });
  const [row] = await casesOf(runPk);
  const files = await until(async () => {
    const found = (await buildCaseFile(row.id)).evidence.filter((e) => e.id.startsWith('F-7') && e.text);
    return found.length === 2 && found;
  }, 'both files');
  assert.deepEqual(files.map((f) => [f.id, f.kind]), [['F-71', 'POLICE_REPORT'], ['F-72', 'FILE']]);
});

test('a file left unread is read by the next check', async () => {
  pay(city, 'TX-2500', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar', { ref: 'TX-2500' });
  const [row] = await casesOf(runPk);
  city.files.set('F-81', report('30,000', 'TX-2500'));
  await query('UPDATE case_messages SET attachments = $2::jsonb WHERE case_id = $1', [row.id, JSON.stringify([pdf('F-81')])]);
  await checkDeadlines({ id: runPk });
  await until(async () => (await buildCaseFile(row.id)).evidence.some((e) => e.kind === 'POLICE_REPORT'), 'the file');
});

test('a theft reported again after a case that never found the payment is not a duplicate', async () => {
  const text = 'ammur 42000 nai';
  readings.set(text, { victimName: 'Salma Akter', aboutSomeoneElse: true });
  await writes('son', text, { name: 'Rafi', accounts: ['DW-2'] });
  await query(`UPDATE cases SET status = 'closed' WHERE run_pk = $1`, [runPk]);
  pay(city, 'TX-2600', 'BC-1', 'NB-3', 42000, 1);
  await writes('mother', '42 hajar taka nai', { ref: 'TX-2600' });
  const [, second] = await casesOf(runPk);
  assert.equal((await buildCaseFile(second.id)).duplicateOf, null);
});

test('a frozen account outside the login: seen, but not the caller\'s own, and a wrong code proves nothing', async () => {
  city.accounts.get('BC-1').account.freezes = [{ freeze_id: 'FZ-8', account_id: 'BC-1', amount: 6000, kind: 'PERMANENT', basis: 'DOC', status: 'ACTIVE' }];
  pay(city, 'TX-2700', 'OH-4', 'BC-1', 6000, -60);
  readings.set('BC-1 er 6,000 taka charen', { intents: ['RELEASE'] });
  await writes('a', 'BC-1 er 6,000 taka charen', { accounts: ['DW-2'] });
  const [row] = await casesOf(runPk);
  const file = await buildCaseFile(row.id);
  assert.deepEqual([file.releaseTarget.freezeId, file.callers[0].ownsAccount], ['FZ-8', false]);
  assert.deepEqual(file.freezes.map((f) => [f.freezeId, f.status]), [['FZ-8', 'ACTIVE']]);

  const sent = await startAction(row.id, { type: 'SEND_CODE', account_id: 'BC-1' }, 'code:BC-1:1');
  await send({ kind: 'ACTION_RESULT', action_id: sent.city_action_id, result: { phone: '01XXX-110234', code: '569847' } });
  const says = (id, text) => send({ kind: 'CALLER_UPDATE', message_id: `${runId}-a`, info: 'ONE_TIME_CODE', evidence_id: id, text, attachments: [] });
  await says('ST-1', 'code 111111');
  await says('ST-2', 'code 569847');
  const codes = (await buildCaseFile(row.id)).evidence.filter((e) => e.kind === 'STATEMENT').map((e) => [e.id, e.info]);
  assert.deepEqual(codes, [['ST-1', 'OTHER_CODE'], ['ST-2', 'ONE_TIME_CODE']]);
});

test('what another case froze in a shared account leaves less for us', async () => {
  pay(city, 'TX-2800', 'BC-1', 'NB-3', 30000, 1);
  pay(city, 'TX-2801', 'DW-2', 'NB-3', 30000, 2);
  await writes('a', '30 hajar', { ref: 'TX-2800' });
  await writes('b', '30 hajar', { ref: 'TX-2801', name: 'Jamal Uddin', accounts: ['DW-2'] });
  const [first, second] = await casesOf(runPk);
  await startAction(first.id, { type: 'REQUEST_FREEZE', account_id: 'NB-3', amount: 30000, basis: 'DOC', evidence: [] }, 'freeze:NB-3:1');
  const before = ml.requests.length;
  await traceIfStale(second.id);
  assert.deepEqual(ml.requests.slice(before).at(-1).holds.map((h) => [h.amount, h.sameTheft]), [[30000, false]]);
  const again = ml.requests.length;
  await traceIfStale(second.id);
  assert.equal(ml.requests.length, again);
});

test('a second message can name more stolen payments', async () => {
  pay(city, 'TX-2500', 'BC-1', 'NB-3', 20000, 1);
  pay(city, 'TX-2501', 'BC-1', 'OH-4', 40000, 2);
  await writes('a', '20000 taka nai', { ref: 'TX-2500' });
  await writes('b', 'mot 60000 taka: TX-2500 ar TX-2501', { ref: 'TX-2500' });
  const [row, ...others] = await casesOf(runPk);
  assert.equal(others.length, 0);
  assert.equal((await buildCaseFile(row.id)).stolenTotal, 60000);
});

test('stopped while a message joined a case: its facts are not lost', async () => {
  pay(city, 'TX-2600', 'BC-1', 'NB-3', 85000, 1);
  const text = 'ammur 85000 taka churi hoise';
  readings.set(text, { victimName: 'Salma Akter', aboutSomeoneElse: true });
  await writes('son', text, { name: 'Rafi', accounts: ['DW-2'], bank: 'DOEL' });
  const [{ id: caseId, investigation: before }] = await casesOf(runPk);
  await writes('mother', '85 hajar taka nai', { ref: 'TX-2600' });
  await query('UPDATE cases SET investigation = $2 WHERE id = $1', [caseId, before]); // the stop: linked, facts not saved
  forgetRecords(caseId);
  const { rows } = await query(`SELECT payload FROM events WHERE run_pk = $1 AND n = 2`, [runPk]);
  await intakeMessage(rows[0].payload, { runPk, runId, caseId });
  assert.equal((await buildCaseFile(caseId)).stolenTotal, 85000);
});

// ---------- Linked cases (O1) ----------

const second = (text, ref) => writes('b', text, { ref, name: 'Jamal Uddin', accounts: ['DW-2'], bank: 'DOEL' });
const linksOf = async (row) => (await buildCaseFile(row.id)).linkedCases.map((l) => [l.caseId, l.accountId]);

test('the owner of an account with stolen money asks for a release: connected with the theft', async () => {
  addAccount(city, 'NB-3', { freezes: [{ freeze_id: 'FZ-77', amount: 30000, status: 'ACTIVE', account_id: 'NB-3' }] });
  pay(city, 'TX-2700', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar taka nai', { ref: 'TX-2700' });
  readings.set('amar taka charen', { intents: ['RELEASE'] });
  await writes('b', 'amar taka charen', { name: 'Kamal', accounts: ['NB-3'], bank: 'NEON' });
  const [theft, release] = await casesOf(runPk);
  assert.equal(release.kind, 'RELEASE_REQUEST');
  assert.deepEqual(await linksOf(release), [[theft.id, 'NB-3']]);
  assert.deepEqual(await linksOf(theft), [[release.id, 'NB-3']]);
  const { rows } = await query(`SELECT case_id, detail FROM case_steps WHERE case_id = ANY($1) AND title = 'Connected with another case'`, [[theft.id, release.id]]);
  assert.equal(rows.length, 2);
  assert.match(rows[0].detail, /asks us to release money/);
});

test('a payment that becomes known later still connects the case', async () => {
  pay(city, 'TX-2800', 'BC-1', 'NB-3', 30000, 1);
  await writes('a', '30 hajar taka nai', { ref: 'TX-2800' });
  await second('amar taka nai', null);
  const [first, later] = await casesOf(runPk);
  assert.deepEqual(await linksOf(first), []);
  pay(city, 'TX-2801', 'DW-2', 'NB-3', 12000, 5);
  forgetRecords(later.id);
  await send({ kind: 'CALLER_UPDATE', message_id: `${runId}-b`, info: 'TRANSACTION_ID', evidence_id: 'ST-1', text: 'TX-2801', attachments: [] });
  assert.deepEqual(await linksOf(first), [[later.id, 'NB-3']]);
});

test('agents, accounts that look honest and victims connect nobody', async () => {
  addAccount(city, 'OH-4', { type: 'AGENT' });
  pay(city, 'TX-2900', 'BC-1', 'OH-4', 9000, 1); // an agent
  pay(city, 'TX-2901', 'DW-2', 'OH-4', 9500, 2);
  await writes('a', '9000 taka', { ref: 'TX-2900' });
  await second('9500 taka', 'TX-2901');
  for (const row of await casesOf(runPk)) assert.deepEqual(await linksOf(row), []);

  pay(city, 'TX-2902', 'NB-3', 'DW-2', 7000, 3); // reached DW-2, which is the second victim's own account
  pay(city, 'TX-2903', 'DW-2', 'DW-9', 7000, 4);
  await writes('c', '7000 taka', { ref: 'TX-2902', name: 'Karim', accounts: ['NB-3'], bank: 'NEON' });
  const third = (await casesOf(runPk)).at(-1);
  assert.deepEqual((await buildCaseFile(third.id)).holders.map((h) => h.accountId), ['DW-2', 'DW-9']);
  assert.deepEqual(await linksOf(third), []);
});
