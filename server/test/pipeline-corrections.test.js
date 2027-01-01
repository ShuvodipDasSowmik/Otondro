// O3, officer corrections: the whole way from a review to a later decision. In-memory database, fake city, fake judge,
// and a stub (or nothing at all) in place of the ML service.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { query } from '../src/db.js';
import { signAccessToken } from '../src/services/auth.js';
import { checkPlan, executePlan } from '../src/services/pipeline/actions.js';
import { buildCaseFile } from '../src/services/pipeline/caseFile.js';
import { markStaleCorrections } from '../src/services/pipeline/corrections.js';
import { decide } from '../src/services/pipeline/decide.js';
import { clearJudgements } from '../src/services/pipeline/judge.js';
import { caseInNewRun } from './support/engine.js';

// ---------- The ML service: a stub that we can also switch off ----------
let mlWords = null; // null: finds nothing; a list: returns the first candidate with these words
const mlAsked = [];
const ml = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks));
  mlAsked.push(body);
  const matches = mlWords ? [{ id: body.corrections[0].id, similarity: 0.9, matchedOn: mlWords }] : [];
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ matches }));
});
let mlUrl;
let api;
let base;

before(async () => {
  await new Promise((resolve) => ml.listen(0, '127.0.0.1', resolve));
  mlUrl = `http://127.0.0.1:${ml.address().port}`;
  config.ML_SERVER_URL = mlUrl;
  api = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => api.once('listening', resolve));
  base = `http://127.0.0.1:${api.address().port}/api`;

  await query("UPDATE banks SET portal_status = 'approved'");
  for (const id of ['NEON-1', 'NEON-2', 'DOEL-1']) {
    await query("INSERT INTO documents (id, bank_id, status) VALUES ($1, $2, 'current')", [id, id.slice(0, 4)]);
  }
});
after(() => {
  ml.close();
  api.close();
});

// ---------- Helpers ----------
async function officer(bankId, role = 'bank_officer') {
  const { rows } = await query(
    `INSERT INTO users (email, full_name, role, bank_id, password_hash, status)
     VALUES (gen_random_uuid()::text || '@bank.example', 'Made Up', $1, $2, 'x', 'approved') RETURNING id`,
    [role, bankId],
  );
  const cookie = `accessToken=${signAccessToken(rows[0])}`;
  return async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
}

const PREFIX = { NEON: 'NB', DOEL: 'DW' };
const RISK = { involvement: 'unclear', accountAgeDays: 12, shop: 'no' };

// A theft case with its money still in one account of `bankId`, reported by a Byte City Bank customer.
async function theftCase({ bankId = 'NEON', text = 'Somebody got my OTP code and took the money.', risk = RISK } = {}) {
  const made = await caseInNewRun();
  const account = `${PREFIX[bankId]}-4471`;
  const reading = {
    language: 'en', intents: ['THEFT'], amounts: [20_000], transferRefs: ['TX-1'], accounts: [], victimName: null,
    aboutSomeoneElse: false, givesOrders: false, summary: text,
  };
  const trace = {
    complete: true, cashedOut: 0, checked: [account], releaseTarget: null,
    stolen: [{ ref: 'TX-1', at: '2027-01-01T22:00:00+06:00', amount: 20_000, from: 'BC-1029', to: account }],
    accounts: [{
      accountId: account, bankId, connected: true, received: 20_000, stolenLeft: 20_000, freezeLimit: 20_000,
      evidenceIds: ['TX-1'], risk,
    }],
  };
  await query('UPDATE case_messages SET reading = $2, text = $3 WHERE case_id = $1', [made.caseId, reading, text]);
  await query("UPDATE cases SET kind = 'THEFT', banks = $2, investigation = $3 WHERE id = $1",
    [made.caseId, ['BCB', bankId], { trace, own: ['BC-1029'] }]);
  return { ...made, account, bankId };
}

const entry = (documentId, evidence, more = {}) => ({
  documentId, evidence, quote: 'q', maxTotal: null, maxPerRequest: null, oneRequestPerAccount: false, approvalAbove: null,
  channel: null, temporaryMinutes: null, kind: 'PERMANENT', appliesAbove: null, appliesUpTo: null, ...more,
});
const sheetsFor = (bankId, freeze = [entry(`${bankId}-1`, ['TRACE'])]) => ({ [bankId]: { freeze, confirm: [], release: [], notes: [] } });

const judge = (verdict = 'THEFT') => async () => (
  { data: { verdict, confidence: 0.9, factorsFor: ['f'], factorsAgainst: [], unsureAbout: [], usedCorrections: [] } }
);

// One pipeline step, as the orchestrator does it. `carryOut: false` only plans.
async function step(made, { sheets = sheetsFor(made.bankId), verdict, carryOut = true } = {}) {
  clearJudgements();
  const file = await buildCaseFile(made.caseId);
  const plan = await decide(file, { sheets, judge: judge(verdict) });
  const checked = checkPlan(file, plan, sheets);
  assert.deepEqual(checked.blocked, []);
  if (carryOut) await executePlan(file, checked.plan, checked.blocked);
  return { file, plan };
}

const shape = (plan) => plan.actions.map((a) => a.action.info ?? a.action.type).sort();
const freezesIn = (plan) => plan.actions.filter((a) => a.action.type === 'REQUEST_FREEZE').map((a) => a.action.basis);
const decisionStep = async (caseId) =>
  (await query("SELECT id::int AS id FROM case_steps WHERE case_id = $1 AND data ? 'factorsFor' ORDER BY id LIMIT 1", [caseId])).rows[0].id;
const influences = async (caseId) =>
  (await query("SELECT title, detail, data FROM case_steps WHERE case_id = $1 AND data ? 'correction' ORDER BY id", [caseId])).rows;
const reviewPath = async (made) => `/bank/cases/${made.caseId}/steps/${await decisionStep(made.caseId)}/review`;
const wrong = (reasonCode, shouldHave, note) => ({ verdict: 'WRONG', reasonCode, shouldHave, note });
const clearCorrections = () => query('DELETE FROM corrections');

// A case that was decided, and an officer of the account's bank calls that decision wrong.
async function corrected(body, options = {}) {
  const made = await theftCase(options);
  await step(made, options);
  const call = await officer(made.bankId);
  const answer = await call('PUT', await reviewPath(made), body);
  assert.equal(answer.status, 200);
  return { made, call, ...answer.body };
}

// ---------- Tests ----------

test('without migration 004 reviews answer 503 and decisions go on', async () => {
  const made = await theftCase();
  await step(made);
  const call = await officer('NEON');
  await query('ALTER TABLE corrections RENAME COLUMN verdict TO verdict_later');
  try {
    const answer = await call('PUT', await reviewPath(made), { verdict: 'CORRECT' });
    assert.deepEqual([answer.status, answer.body.error.code], [503, 'MIGRATION_PENDING']);
    for (const path of ['/bank/corrections', '/bank/reviews/summary']) assert.equal((await call('GET', path)).status, 503);
    const detail = await call('GET', `/bank/cases/${made.caseId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.steps.find((s) => s.review).review.reviewable, false);
    assert.equal(freezesIn((await step(await theftCase())).plan).length, 1);
  } finally {
    await query('ALTER TABLE corrections RENAME COLUMN verdict_later TO verdict');
  }
});

test('a correction changes a later similar case, visibly, and no other case', async () => {
  await clearCorrections();
  const { made, review, correction } = await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  assert.equal(review.verdict, 'WRONG');
  assert.deepEqual([correction.effect, correction.decision, correction.appliedCount, correction.stale], ['CAUTION', 'FREEZE', 0, false]);
  assert.equal(correction.caseId, made.caseId);

  // (a) the same kind of case: no freeze any more, a question and a watch instead, and the timeline says why
  const similar = await theftCase();
  const { plan } = await step(similar);
  assert.deepEqual(shape(plan), ['HOW_IT_HAPPENED', 'WATCH_ACCOUNT']);
  assert.ok(plan.decision.unsureAbout.some((u) => u.includes('correction')));
  const steps = await influences(similar.caseId);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].title, `Influenced by correction ${correction.id.slice(0, 8)}`);
  assert.equal(steps[0].data.bankId, 'NEON');
  assert.deepEqual([steps[0].data.correction.id, steps[0].data.correction.effect, steps[0].data.correction.conflict],
    [correction.id, 'CAUTION', false]);
  assert.ok(steps[0].data.correction.matchedOn.includes('the same kind of scam'));
  assert.match(steps[0].detail, /should not have been frozen/);
  await step(similar); // once per case and correction
  assert.equal((await influences(similar.caseId)).length, 1);
  const { rows } = await query('SELECT applied_in FROM corrections WHERE id = $1', [correction.id]);
  assert.deepEqual(rows[0].applied_in, [similar.caseId]);

  // (b) an unrelated case of the same bank
  const unrelated = await theftCase({
    text: 'I paid for a product and no delivery came.',
    risk: { involvement: 'likely', dealtBefore: false, shop: 'no', simChangedHoursAgo: 5 },
  });
  assert.deepEqual(shape((await step(unrelated)).plan), ['REQUEST_FREEZE']);
  assert.deepEqual(await influences(unrelated.caseId), []);

  // (c) the same facts at another bank
  const other = await theftCase({ bankId: 'DOEL' });
  assert.deepEqual(shape((await step(other)).plan), ['REQUEST_FREEZE']);
  assert.deepEqual(await influences(other.caseId), []);
});

test('a correction survives a restart', async () => {
  await clearCorrections();
  const { correction } = await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  clearJudgements();
  // A fresh copy of the module, with nothing in memory: only the database remembers.
  const restarted = await import('../src/services/pipeline/corrections.js?restart');
  const file = await buildCaseFile((await theftCase()).caseId);
  const found = await restarted.findSimilarCorrections(file, 'FREEZE', { sheets: sheetsFor('NEON') });
  assert.deepEqual(found.map((m) => m.id), [correction.id]);
});

test('no correction unlocks a freeze', async () => {
  await clearCorrections();
  await corrected(wrong('MISSED_FREEZE', 'FREEZE'));
  // The bank's rule wants a statement and a police report, and neither is there.
  const sheets = sheetsFor('NEON', [entry('NEON-1', ['TRACE', 'STATEMENT', 'POLICE_REPORT'])]);
  for (const verdict of ['THEFT', 'UNSURE']) {
    const made = await theftCase();
    const { file, plan } = await step(made, { sheets, verdict });
    assert.deepEqual(freezesIn(plan), []);
    assert.equal(plan.urgent, true);
    assert.deepEqual(shape(plan), ['HOW_IT_HAPPENED', 'POLICE_REPORT', 'WATCH_ACCOUNT']);
    assert.equal((await influences(made.caseId))[0].data.correction.effect, 'URGENCY');
    assert.ok((await query('SELECT flags FROM cases WHERE id = $1', [made.caseId])).rows[0].flags.includes('urgent'));
    // Even a hand-written request with that correction attached is refused.
    const forced = {
      ...plan,
      actions: [{ key: 'freeze:NB-4471:9', action: { type: 'REQUEST_FREEZE', account_id: 'NB-4471', amount: 20_000, basis: 'NEON-1', evidence: ['TX-1'] } }],
    };
    const checked = checkPlan(file, forced, sheets);
    assert.deepEqual(checked.plan.actions, []);
    assert.match(checked.blocked[0].reason, /needs STATEMENT and POLICE_REPORT/);
  }
});

test('urgency turns an unsure case into the reversible step, where the rule allows it', async () => {
  await clearCorrections();
  const sheets = sheetsFor('NEON', [
    entry('NEON-1', ['TRACE', 'STATEMENT']), entry('NEON-2', ['TRACE'], { kind: 'TEMPORARY', temporaryMinutes: 30 }),
  ]);
  const before = (await step(await theftCase(), { sheets, verdict: 'UNSURE', carryOut: false })).plan;
  assert.deepEqual(freezesIn(before), []);
  await corrected(wrong('TOO_SLOW', 'TEMPORARY_FREEZE'), { sheets });
  const after_ = (await step(await theftCase(), { sheets, verdict: 'UNSURE' })).plan;
  assert.deepEqual(freezesIn(after_), ['NEON-2']);
  // A clear "not a theft" stays one.
  const no = (await step(await theftCase(), { sheets, verdict: 'NOT_THEFT', carryOut: false })).plan;
  assert.deepEqual(freezesIn(no), []);
});

test('contradicting corrections change nothing and leave the decision unsure', async () => {
  await clearCorrections();
  const first = await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  const second = await theftCase({ text: 'I want my money back.' }); // not like the first, so it is decided freely
  await step(second);
  await query('UPDATE case_messages SET text = $2 WHERE case_id = $1', [second.caseId, 'Somebody got my OTP code.']);
  await query(`UPDATE case_messages SET reading = jsonb_set(reading, '{summary}', '"OTP code"') WHERE case_id = $1`, [second.caseId]);
  const call = await officer('NEON');
  assert.equal((await call('PUT', await reviewPath(second), wrong('TOO_SLOW', 'FREEZE'))).status, 200);

  const made = await theftCase();
  const { plan } = await step(made);
  assert.deepEqual(shape(plan), ['REQUEST_FREEZE']);
  assert.equal(plan.urgent, undefined);
  assert.ok(plan.decision.unsureAbout.some((u) => u.includes('contradict')));
  const steps = await influences(made.caseId);
  assert.equal(steps.length, 2);
  assert.ok(steps.every((s) => s.data.correction.conflict && /contradict/.test(s.detail)));
  assert.ok(steps.some((s) => s.data.correction.id === first.correction.id));
});

test('a correction about a replaced document is ignored', async () => {
  await clearCorrections();
  const { call, correction } = await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  assert.equal(correction.documentId, 'NEON-1');
  await query("UPDATE documents SET status = 'replaced' WHERE id = 'NEON-1'");
  try {
    assert.deepEqual(shape((await step(await theftCase(), { carryOut: false })).plan), ['REQUEST_FREEZE']); // checked at match time
    assert.equal((await call('GET', '/bank/corrections')).body.corrections[0].stale, true);
    await markStaleCorrections(); // what a library sync does
    assert.equal((await query('SELECT stale FROM corrections WHERE id = $1', [correction.id])).rows[0].stale, true);
  } finally {
    await query("UPDATE documents SET status = 'current' WHERE id = 'NEON-1'");
  }
});

test('a document withdrawn in one run only skips the correction in that run', async () => {
  await clearCorrections();
  await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  const changed = await theftCase();
  await query("INSERT INTO documents (id, run_pk, bank_id, status) VALUES ('NEON-1', $1, 'NEON', 'withdrawn')", [changed.runPk]);
  assert.equal((await step(changed, { carryOut: false })).plan.corrections, undefined);
  assert.equal((await step(await theftCase(), { carryOut: false })).plan.corrections.length, 1);
});

test('a bank reviews only its own cases, and only decisions about it', async () => {
  await clearCorrections();
  const made = await theftCase();
  await step(made);
  const path = await reviewPath(made);
  const sky = await officer('SKY');
  assert.equal((await sky('PUT', path, { verdict: 'CORRECT' })).status, 404);
  const bcb = await officer('BCB'); // concerned, but the decision is about a Neon account
  assert.equal((await bcb('PUT', path, { verdict: 'CORRECT' })).status, 404);
  const detail = (await bcb('GET', `/bank/cases/${made.caseId}`)).body.steps.find((s) => s.review);
  assert.equal(detail.review.reviewable, false);
  assert.equal((await (await officer(null, 'admin'))('PUT', path, { verdict: 'CORRECT' })).status, 403);

  const neon = await officer('NEON');
  assert.equal((await neon('PUT', path, { verdict: 'WRONG' })).status, 400);
  assert.equal((await neon('PUT', path, wrong('NOPE', 'FREEZE'))).status, 400);
  assert.equal((await neon('PUT', `/bank/cases/${made.caseId}/steps/abc/review`, { verdict: 'CORRECT' })).status, 404);
  assert.equal((await neon('PUT', `/bank/cases/${made.caseId}/steps/999999/review`, { verdict: 'CORRECT' })).status, 404);
});

test('the note and the pattern hold no phone number, account id or name', async () => {
  await clearCorrections();
  const note = 'Rahim (01712345678) owns NB-4471, ask nb-4471 and DW-998877.';
  const { made, call, review, correction } = await corrected(wrong('WRONG_ACCOUNT', 'ASK_PROOF', note), {
    risk: { ...RISK, memos: ['rent to Rahim 01712345678'], regularIncome: [{ amount: 9000, payer: 'Rahim', months: 3, memo: 'x' }] },
  });
  const { rows } = await query('SELECT note, reason, fingerprint FROM corrections WHERE id = $1', [correction.id]);
  for (const text of [review.note, rows[0].note, rows[0].reason, JSON.stringify(rows[0].fingerprint)]) {
    assert.doesNotMatch(text, /Rahim|01712345678|NB-4471|nb-4471|DW-998877/);
  }
  assert.match(rows[0].note, /^\[name\] .*NB-••71.*DW-••77/);
  assert.deepEqual(rows[0].fingerprint.facts.memos, ['rent']);
  assert.deepEqual([rows[0].fingerprint.scamType, rows[0].fingerprint.amountBand, rows[0].fingerprint.signs.newAccount],
    ['OTP_OR_CODE', '10K_25K', true]);
  const detail = (await call('GET', `/bank/cases/${made.caseId}`)).body.steps.find((s) => s.review);
  assert.deepEqual([detail.review.verdict, detail.review.reasonCode, detail.review.reviewable], ['WRONG', 'WRONG_ACCOUNT', true]);
});

test('one review per decision, and "not reviewed" is never counted as correct', async () => {
  await query('DELETE FROM case_steps'); // count only what this test makes
  await clearCorrections();
  const made = await theftCase();
  await step(made);
  await step(await theftCase()); // stays not reviewed
  const call = await officer('NEON');
  const path = await reviewPath(made);
  await call('PUT', path, wrong('WRONG_AMOUNT', 'OTHER'));
  let summary = (await call('GET', '/bank/reviews/summary')).body;
  assert.deepEqual(
    [summary.decisions, summary.reviewed, summary.correct, summary.wrong, summary.notReviewed, summary.wrongByReason],
    [2, 1, 0, 1, 1, { WRONG_AMOUNT: 1 }],
  );
  assert.deepEqual(summary.targets, { reviewed: 738, wrong: 185, label: 'planning estimate, not a guarantee' });

  const replaced = await call('PUT', path, { verdict: 'CORRECT' });
  assert.deepEqual([replaced.status, replaced.body.correction], [200, null]);
  assert.equal((await query('SELECT count(*)::int AS n FROM corrections')).rows[0].n, 1);
  summary = (await call('GET', '/bank/reviews/summary')).body;
  assert.deepEqual([summary.correct, summary.wrong, summary.notReviewed], [1, 0, 1]);
  assert.deepEqual((await call('GET', '/bank/corrections')).body.corrections, []);

  const admin = await officer(null, 'admin');
  const all = (await admin('GET', '/admin/reviews/summary')).body;
  assert.deepEqual([all.totals.decisions, all.totals.correct, all.totals.notReviewed], [2, 1, 1]);
  assert.equal(all.banks.find((b) => b.bankId === 'NEON').decisions, 2);
  assert.equal(all.banks.find((b) => b.bankId === 'SKY').decisions, 0);
  assert.equal((await call('GET', '/admin/reviews/summary')).status, 403);
});

test('the ML matcher adds its words, sees only this bank, and may be down', async () => {
  await clearCorrections();
  const neon = await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'));
  await corrected(wrong('SHOULD_NOT_FREEZE', 'ASK_PROOF'), { bankId: 'DOEL' });

  mlWords = ['a new account', 'the same bank'];
  mlAsked.length = 0;
  const withMl = (await step(await theftCase(), { carryOut: false })).plan.corrections;
  assert.deepEqual(withMl.map((m) => m.id), [neon.correction.id]);
  assert.ok(withMl[0].matchedOn.includes('the same bank'));
  assert.deepEqual(mlAsked.flatMap((b) => b.corrections.map((c) => c.id)), [neon.correction.id]);
  assert.doesNotMatch(JSON.stringify(mlAsked), /should not have been/);

  mlWords = null;
  config.ML_SERVER_URL = 'http://127.0.0.1:9'; // nobody listens
  try {
    const alone = (await step(await theftCase(), { carryOut: false })).plan.corrections;
    assert.deepEqual(alone.map((m) => m.id), [neon.correction.id]);
  } finally {
    config.ML_SERVER_URL = mlUrl;
  }
});

// Caution doubts the story, not the proof: it caps the verdict, and marks the plan so that the bank rule's
// complete confirm proof can still make a temporary freeze permanent (decide checks plan.cautionCapped).
test('caution caps the verdict but lets complete confirm proof through', async () => {
  const { applyCorrectionGuidance } = await import('../src/services/pipeline/corrections.js');
  const plan = { doubts: [] };
  const verdict = applyCorrectionGuidance(plan, [{ id: 'c1', effect: 'CAUTION' }], 'THEFT');
  assert.equal(verdict, 'UNSURE');
  assert.equal(plan.cautionCapped, true);
  const plain = { doubts: [] };
  assert.equal(applyCorrectionGuidance(plain, [], 'THEFT'), 'THEFT');
  assert.equal(plain.cautionCapped, undefined);
});
