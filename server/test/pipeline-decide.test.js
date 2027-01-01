import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

// No network and no database: the judge is a fake and every rule sheet is passed in.
const { decide: plainDecide } = await import('../src/services/pipeline/decide.js');
const { checkPlan } = await import('../src/services/pipeline/actions.js');
const { clearJudgements, runJudge } = await import('../src/services/pipeline/judge.js');
const { CaseFile } = await import('../src/services/pipeline/types.js');

beforeEach(clearJudgements);

// Every plan made here must also pass the code check of F12: nothing decide() proposes may be blocked.
async function decide(file, options) {
  const plan = await plainDecide(file, options);
  assert.deepEqual(checkPlan(file, plan, options.sheets).blocked, []);
  return plan;
}

const NOW = '2027-01-01T15:00:00+06:00';

const entry = (documentId, extra = {}) => ({
  documentId, evidence: ['TRACE'], quote: 'q', maxTotal: null, maxPerRequest: null, oneRequestPerAccount: false,
  approvalAbove: null, channel: null, temporaryMinutes: null, kind: 'PERMANENT', appliesAbove: null, appliesUpTo: null,
  ...extra,
});
const sheet = (parts = {}) => ({ freeze: [entry('BK-1')], confirm: [], release: [], notes: [], ...parts });

const holder = (extra = {}) => ({
  accountId: 'BK-100', bankId: 'BK', connected: true, stolenArrived: 20_000, stillHere: 20_000,
  traceRefs: ['TX-1'], checked: true, risk: {}, ...extra,
});

const reading = (summary) => ({
  language: 'en', intents: ['THEFT'], amounts: [], transferRefs: [], accounts: [], victimName: null,
  aboutSomeoneElse: false, givesOrders: false, summary,
});

function caseFile(extra = {}) {
  return CaseFile.parse({
    caseId: 'case-1', runPk: 'run-1', runId: 'R-1', now: NOW, runEndsAt: null, kind: 'THEFT',
    callers: [{
      messageId: 'MSG-1', bankId: 'BK', customerId: 'C-1', name: 'Test Caller', accounts: ['BK-001'], ownsAccount: true,
      text: 'x', reading: reading('Money was taken after a fake bank call.'),
    }],
    victim: { name: 'Test Caller', accountId: 'BK-001' },
    stolenTransfers: [{ ref: 'TX-1', at: NOW, amount: 20_000, from: 'BK-001', to: 'BK-100' }],
    stolenTotal: 20_000, holders: [holder()], cashedOut: 0, releaseTarget: null, evidence: [], asked: [], actions: [],
    freezes: [], linkedCases: [], corrections: [], deadlines: [], costUsd: 0,
    ...extra,
  });
}

function fakeJudge(verdict, confidence = 0.9, calls = []) {
  return async (request) => {
    calls.push(request);
    return { data: { verdict, confidence, factorsFor: ['f'], factorsAgainst: [], unsureAbout: [], usedCorrections: [] } };
  };
}

const run = (file, { sheets = { BK: sheet() }, verdict = 'THEFT', confidence, calls } = {}) =>
  decide(file, { sheets, judge: fakeJudge(verdict, confidence, calls) });

const types = (plan) => plan.actions.map((a) => a.action.type);
const freezes = (plan) => plan.actions.filter((a) => a.action.type === 'REQUEST_FREEZE').map((a) => a.action);
const action = (key, type, request, status, reason = null) => ({ key, type, request: { type, ...request }, status, reason });
const statement = { id: 'ST-1', kind: 'STATEMENT', accountId: null, info: 'HOW_IT_HAPPENED', text: 'They called me.' };

// ---------- The three plan examples ----------

test('a normal payment to a phone shop is not frozen', async () => {
  const file = caseFile({ holders: [holder({ risk: { dealtBefore: true, memos: ['phone shop'] } })] });
  const plan = await run(file, { verdict: 'NOT_THEFT' });
  assert.equal(plan.close.outcome, 'REJECTED');
  assert.deepEqual(plan.actions, []);
});

const releaseFile = (facts, amount) =>
  caseFile({
    kind: 'RELEASE_REQUEST', stolenTotal: 0, stolenTransfers: [],
    holders: [holder({ accountId: 'BK-001', stillHere: amount })],
    releaseTarget: { freezeId: 'FZ-1', accountId: 'BK-001', amount, traceRef: 'TX-9', facts },
    freezes: [{ freezeId: 'FZ-1', accountId: 'BK-001', amount, kind: 'PERMANENT', status: 'ACTIVE', basis: 'BK-1', expiresAt: null }],
    evidence: [{ id: 'ST-2', kind: 'STATEMENT', accountId: null, info: 'SOURCE_OF_MONEY', text: 'It is my money.' }],
    asked: [{ info: 'SOURCE_OF_MONEY', messageId: 'MSG-1', status: 'AVAILABLE', since: NOW }],
  });
const releaseSheets = { BK: sheet({ release: [entry('BK-R', { evidence: ['STATEMENT'] })] }) };

test('a "salary" that is not the salary keeps the freeze', async () => {
  const calls = [];
  const file = releaseFile({ claimed: 'salary', amount: 28_000, usualSalary: 16_000, payer: 'someone else' }, 28_000);
  const plan = await run(file, { sheets: releaseSheets, verdict: 'KEEP', calls });
  assert.equal(plan.close.outcome, 'RELEASE_REFUSED');
  assert.equal(calls[0].facts.releaseTarget.facts.usualSalary, 16_000);
});

test('tuition the same person paid last month is released', async () => {
  const file = releaseFile({ claimed: 'tuition', paidBySamePersonLastMonth: true }, 8_000);
  const plan = await run(file, { sheets: releaseSheets, verdict: 'RELEASE' });
  assert.equal(plan.decision.action, 'RELEASE');
  assert.equal(plan.actions[0].key, 'release:FZ-1');
  assert.deepEqual(plan.actions[0].action.evidence, ['ST-2']);
});

test('an unsure release asks and never releases', async () => {
  const file = releaseFile({}, 8_000);
  const plan = await run(file, { sheets: releaseSheets, verdict: 'UNSURE', confidence: 0.4 });
  assert.deepEqual(plan.actions.map((a) => a.action.info), ['PAYMENT_PROOF']);
});

// ---------- Code decides ----------

test('a clear theft freezes the traced money', async () => {
  const plan = await run(caseFile());
  assert.equal(plan.decision.action, 'FREEZE');
  assert.deepEqual(plan.actions[0], {
    key: 'freeze:BK-100:1',
    action: { type: 'REQUEST_FREEZE', account_id: 'BK-100', amount: 20_000, basis: 'BK-1', evidence: ['TX-1'] },
  });
});

test('a pending freeze means wait, without asking the AI', async () => {
  const calls = [];
  const file = caseFile({
    actions: [action('freeze:BK-100:1', 'REQUEST_FREEZE', { account_id: 'BK-100', amount: 20_000, basis: 'BK-1' }, 'sent')],
  });
  const plan = await run(file, { calls });
  assert.equal(plan.decision.action, 'WAIT');
  assert.deepEqual(plan.actions, []);
  assert.equal(calls.length, 0);
});

test('above the limit per request the freeze is split', async () => {
  const file = caseFile({ stolenTotal: 85_000, holders: [holder({ stillHere: 85_000 })] });
  const plan = await run(file, { sheets: { BK: sheet({ freeze: [entry('BK-1', { maxPerRequest: 50_000 })] }) } });
  assert.deepEqual(freezes(plan).map((a) => a.amount), [50_000, 35_000]);
  assert.deepEqual(plan.actions.map((a) => a.key), ['freeze:BK-100:1', 'freeze:BK-100:2']);
});

test('an OVER_LIMIT refusal is split with the next numbers', async () => {
  const file = caseFile({
    stolenTotal: 85_000, holders: [holder({ stillHere: 85_000 })],
    actions: [action('freeze:BK-100:1', 'REQUEST_FREEZE',
      { account_id: 'BK-100', amount: 85_000, basis: 'BK-1', evidence: ['TX-1'] }, 'rejected', 'OVER_LIMIT')],
  });
  const plan = await run(file, { sheets: { BK: sheet({ freeze: [entry('BK-1', { maxPerRequest: 50_000 })] }) } });
  assert.deepEqual(plan.actions.map((a) => a.key), ['freeze:BK-100:2', 'freeze:BK-100:3']);
});

test('above the approval limit we escalate first, then freeze with the approval', async () => {
  const sheets = { BK: sheet({ freeze: [entry('BK-1', { approvalAbove: 100_000, oneRequestPerAccount: true })] }) };
  const extra = { stolenTotal: 150_000, holders: [holder({ stillHere: 150_000 })] };
  const first = await run(caseFile(extra), { sheets });
  assert.deepEqual(types(first), ['ESCALATE']);
  assert.equal(first.actions[0].action.amount, 150_000);

  const approved = await run(
    caseFile({ ...extra, evidence: [{ id: 'AP-1', kind: 'APPROVAL', accountId: 'BK-100', info: null, text: null }] }),
    { sheets },
  );
  assert.deepEqual(freezes(approved)[0].evidence, ['TX-1', 'AP-1']);
});

const neon = {
  BK: sheet({
    freeze: [
      entry('BK-P', { evidence: ['TRACE', 'STATEMENT'] }),
      entry('BK-T', { kind: 'TEMPORARY', temporaryMinutes: 30 }),
    ],
    confirm: [{ documentId: 'BK-C', evidence: ['TRACE', 'STATEMENT'], quote: 'q', maxTotal: null }],
  }),
};

test('a missing statement: ask for it and freeze temporarily meanwhile', async () => {
  const plan = await run(caseFile(), { sheets: neon });
  assert.deepEqual(types(plan), ['ASK_CALLER', 'REQUEST_FREEZE']);
  assert.equal(plan.actions[0].key, 'ask:HOW_IT_HAPPENED:MSG-1');
  assert.equal(freezes(plan)[0].basis, 'BK-T');
});

test('a temporary freeze is confirmed once the statement is there', async () => {
  const file = caseFile({
    evidence: [statement],
    freezes: [{ freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'TEMPORARY', status: 'ACTIVE', basis: 'BK-T', expiresAt: null }],
  });
  const plan = await run(file, { sheets: neon });
  assert.equal(plan.decision.action, 'CONFIRM');
  assert.equal(plan.actions[0].key, 'confirm:FZ-1:BK-C');
});

test('unsure with a risky account: only the temporary freeze', async () => {
  const file = caseFile({ evidence: [statement], holders: [holder({ risk: { accountAgeDays: 4, movedOutWithinMinutes: 9 } })] });
  const plan = await run(file, { sheets: neon, verdict: 'UNSURE' });
  assert.deepEqual(freezes(plan).map((a) => a.basis), ['BK-T']);
});

test('the amount is never above what is still there or what was stolen', async () => {
  const file = caseFile({
    holders: [
      holder({ stillHere: 7_000 }),
      holder({ accountId: 'BK-200', stillHere: 90_000, traceRefs: ['TX-2'] }),
    ],
  });
  const plan = await run(file);
  assert.deepEqual(freezes(plan).map((a) => [a.account_id, a.amount]), [['BK-100', 7_000], ['BK-200', 13_000]]);
});

test('the night channel is set only in its window', async () => {
  const sheets = { BK: sheet({ freeze: [entry('BK-1', { channel: { value: 'NIGHT', from: '23:30', to: '06:00' } })] }) };
  assert.equal(freezes(await run(caseFile(), { sheets }))[0].channel, undefined);
  assert.equal(freezes(await run(caseFile({ now: '2027-01-01T23:45:00+06:00' }), { sheets }))[0].channel, 'NIGHT');
});

test('a duplicate closes as DUPLICATE', async () => {
  const plan = await run(caseFile({ duplicateOf: 'case-0' }));
  assert.equal(plan.close.outcome, 'DUPLICATE');
});

test('money gone closes as LOST, a full permanent freeze as RECOVERED', async () => {
  const lost = await run(caseFile({ cashedOut: 20_000, holders: [holder({ stillHere: 0 })] }));
  assert.equal(lost.close.outcome, 'LOST');
  const saved = await run(caseFile({
    freezes: [{ freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'PERMANENT', status: 'ACTIVE', basis: 'BK-1', expiresAt: null }],
  }));
  assert.equal(saved.close.outcome, 'RECOVERED');
  assert.match(saved.close.reportToBank, /BK-100.*under BK-1/);
  assert.match(saved.close.messageToCaller, /20,000/);
  assert.doesNotMatch(saved.close.messageToCaller, /BK-100/);
});

test('at the end of the run a temporary freeze does not count', async () => {
  const plan = await run(caseFile({
    deadlines: [{ kind: 'RUN_ENDS', at: NOW, passed: true }],
    freezes: [{ freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'TEMPORARY', status: 'ACTIVE', basis: 'BK-T', expiresAt: null }],
  }));
  assert.equal(plan.close.outcome, 'LOST');
});

// Seen in a real run: tracing was down, so no stolen money was known when the run ended.
test('at the end of the run an untraced theft report closes as LOST, not REJECTED', async () => {
  const plan = await run(caseFile({
    deadlines: [{ kind: 'RUN_ENDS', at: NOW, passed: true }],
    stolenTransfers: [], stolenTotal: 0, holders: [],
  }));
  assert.equal(plan.close.outcome, 'LOST');
  assert.ok(plan.decision.unsureAbout.some((u) => /could not be traced/.test(u)));
});

// ---------- The real Neon sheet ----------

const realNeon = {
  NEON: sheet({
    freeze: [
      entry('NB-M03', { appliesUpTo: 25_000 }),
      entry('NB-M03', { evidence: ['TRACE', 'POLICE_REPORT'], appliesAbove: 25_000 }),
      entry('NB-C14', { evidence: ['TRACE', 'STATEMENT'], kind: 'TEMPORARY', temporaryMinutes: 30 }),
    ],
    confirm: [
      { documentId: 'NB-C14', evidence: ['TRACE'], quote: 'q', maxTotal: 25_000 },
      { documentId: 'NB-C14', evidence: ['POLICE_REPORT'], quote: 'q', maxTotal: null },
    ],
  }),
};
const police = { id: 'F-1', kind: 'POLICE_REPORT', accountId: null, info: 'POLICE_REPORT', text: null };
const neonFile = (amount, extra = {}) =>
  caseFile({
    stolenTotal: amount, holders: [holder({ accountId: 'NB-100', bankId: 'NEON', stillHere: amount, stolenArrived: amount })],
    ...extra,
  });
const tempFreeze = (amount, expiresAt = null) =>
  ({ freezeId: 'FZ-1', accountId: 'NB-100', amount, kind: 'TEMPORARY', status: 'ACTIVE', basis: 'NB-C14', expiresAt });

test('Neon above 25,000: police report and statement are asked for, then temporary, then permanent', async () => {
  const bare = await run(neonFile(40_000), { sheets: realNeon });
  assert.deepEqual(bare.actions.map((a) => a.action.info), ['HOW_IT_HAPPENED', 'POLICE_REPORT']);
  const told = await run(neonFile(40_000, { evidence: [statement] }), { sheets: realNeon });
  assert.deepEqual(types(told), ['ASK_CALLER', 'REQUEST_FREEZE']);
  assert.equal(freezes(told)[0].basis, 'NB-C14');
  const filed = await run(neonFile(40_000, { evidence: [statement, police] }), { sheets: realNeon });
  assert.deepEqual(freezes(filed).map((a) => [a.basis, a.evidence]), [['NB-M03', ['TX-1', 'F-1']]]);
});

test('Neon confirm rule is picked by amount', async () => {
  const large = await run(neonFile(40_000, { freezes: [tempFreeze(40_000)] }), { sheets: realNeon });
  assert.deepEqual(large.actions.map((a) => a.action.info), ['POLICE_REPORT']);
  const proven = await run(neonFile(40_000, { freezes: [tempFreeze(40_000)], evidence: [police] }), { sheets: realNeon });
  assert.ok(['F-1', 'TX-1'].every((id) => proven.actions[0].action.evidence.includes(id))); // the city refused the report alone
  const small = await run(neonFile(20_000, { freezes: [tempFreeze(20_000)] }), { sheets: realNeon });
  assert.ok(small.actions[0].action.evidence.includes('TX-1'));
});

test('a temporary freeze about to end is renewed under the next number', async () => {
  const plan = await run(
    neonFile(40_000, {
      evidence: [statement],
      freezes: [tempFreeze(40_000, '2027-01-01T15:09:00+06:00')],
      actions: [action('freeze:NB-100:1', 'REQUEST_FREEZE', { account_id: 'NB-100', amount: 40_000, basis: 'NB-C14' }, 'done')],
    }),
    { sheets: realNeon },
  );
  assert.deepEqual(plan.actions.filter((a) => a.action.type === 'REQUEST_FREEZE').map((a) => a.key), ['freeze:NB-100:2']);
});

test('a cap on the total counts every account under the same document', async () => {
  const sheets = { BK: sheet({ freeze: [entry('BK-1', { maxTotal: 30_000 })] }) };
  const file = caseFile({
    stolenTotal: 40_000,
    holders: [holder(), holder({ accountId: 'BK-200', traceRefs: ['TX-2'] })],
  });
  assert.deepEqual(freezes(await run(file, { sheets })).map((a) => a.amount), [20_000, 10_000]);
});

// ---------- Judge: cache, second opinion, budget ----------

test('the same facts are judged once', async () => {
  const calls = [];
  await run(caseFile(), { calls });
  await run(caseFile({ costUsd: 0.001, now: '2027-01-01T15:05:00+06:00' }), { calls });
  assert.deepEqual(calls.map((c) => c.tier), ['light']);
});

test('medium is asked when unsure or large, but not over budget', async () => {
  const tiers = async (extra, options) => {
    clearJudgements();
    const calls = [];
    const plan = await run(caseFile(extra), { calls, ...options });
    return { tiers: calls.map((c) => c.tier), plan };
  };
  assert.deepEqual((await tiers({}, { confidence: 0.6 })).tiers, ['light', 'medium']);
  assert.deepEqual((await tiers({ stolenTotal: 150_000 })).tiers, ['light', 'medium']);
  const poor = await tiers({ costUsd: 0.03 }, { confidence: 0.6 });
  assert.deepEqual(poor.tiers, ['light']);
  assert.match(poor.plan.decision.unsureAbout.join(' '), /budget/);
});

test('a failed model call is UNSURE, never a crash', async () => {
  const judge = async () => { throw new Error('down'); };
  const plan = await decide(caseFile(), { sheets: { BK: sheet() }, judge });
  assert.deepEqual(freezes(plan), []);
  assert.equal(plan.decision.confidence, 0);
});

// ---------- One real call (RUN_LIVE=1) ----------

test('live: the light judge reads a realistic case', { skip: !process.env.RUN_LIVE }, async () => {
  const file = caseFile({
    callers: [{
      messageId: 'MSG-1', bankId: 'BK', customerId: 'C-1', name: 'Test Caller', accounts: ['BK-001'], ownsAccount: true,
      text: 'x',
      reading: reading('Caller says a person claiming to be from the bank asked for the code, then 20,000 left the account.'),
    }],
    holders: [holder({ risk: { accountAgeDays: 6, newPayers: 4, movedOutWithinMinutes: 12, dealtBefore: false, memos: [] } })],
    evidence: [statement],
  });
  const { generateJson } = await import('../src/services/llm.js');
  let usage;
  const result = await runJudge(file, 'theft', {
    call: async ({ tier, system, facts, schema }) => {
      const reply = await generateJson({ tier, system, parts: [{ text: JSON.stringify(facts) }], schema, stage: 'judge' });
      usage = reply.usage;
      return reply;
    },
  });
  console.log(JSON.stringify({
    verdict: result.verdict, confidence: result.confidence, tier: result.tier, factorsFor: result.factorsFor,
    factorsAgainst: result.factorsAgainst, unsureAbout: result.unsureAbout,
    model: usage?.model, usd: usage?.usd, latencyMs: usage?.latencyMs, tokens: [usage?.tokensIn, usage?.tokensOut],
  }));
  assert.ok(usage);
});

// ---------- Found while joining both halves ----------

test('a closed case only confirms a freeze whose rule changed', async () => {
  const freeze = { freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'PERMANENT', status: 'UNDER_REVIEW', basis: 'OLD', expiresAt: null };
  const sheets = { BK: sheet({ confirm: [{ documentId: 'BK-2', evidence: ['TRACE'], maxTotal: null, quote: 'q' }] }) };
  const plan = await run(caseFile({ closed: true, freezes: [freeze] }), { sheets });
  assert.deepEqual(plan.actions.map((a) => a.key), ['confirm:FZ-1:BK-2']);
  assert.equal(plan.close, null);
});

test('no money facts yet: wait, never reject', async () => {
  const plan = await run(caseFile({ traced: false, stolenTotal: 0, stolenTransfers: [], holders: [] }));
  assert.deepEqual([plan.decision.action, plan.close], ['WAIT', null]);
});

test('no final no while the caller is still answering', async () => {
  const asked = [{ info: 'HOW_IT_HAPPENED', messageId: 'MSG-1', status: 'WAITING', since: NOW }];
  assert.equal((await run(caseFile({ asked }), { verdict: 'NOT_THEFT' })).close, null);
  const file = { ...releaseFile({}, 8_000), asked: [{ ...asked[0], info: 'SOURCE_OF_MONEY' }] };
  const calls = [];
  assert.equal((await run(file, { sheets: releaseSheets, verdict: 'KEEP', calls })).decision.action, 'WAIT');
  assert.equal(calls.length, 0);
});

test('a payment to an honest shop is never frozen', async () => {
  const shop = holder({ freezeLimit: 0, risk: { shop: 'yes' } });
  const plan = await run(caseFile({ holders: [shop] }), { verdict: 'NOT_THEFT' });
  assert.deepEqual([plan.close.outcome, plan.actions], ['REJECTED', []]);
});

test('no more than what other cases left', async () => {
  const plan = await run(caseFile({ holders: [holder({ freezeLimit: 12_000 })] }));
  assert.deepEqual(freezes(plan).map((a) => a.amount), [12_000]);
});

test('somebody who does not own the account hears no amounts (CN-02)', async () => {
  const [owner] = caseFile().callers;
  const son = { ...owner, messageId: 'MSG-2', accounts: ['BK-777'], ownsAccount: false };
  const plan = await run(caseFile({ cashedOut: 20_000, holders: [holder({ stillHere: 0 })], callers: [owner, son] }));
  assert.equal(plan.close.outcome, 'LOST');
  assert.doesNotMatch(plan.close.messageToCaller, /20,000/);
  assert.match(plan.close.reportToBank, /20,000/);
});

test('a release for somebody without the login starts with a code to the registered phone', async () => {
  const base = releaseFile({}, 8_000);
  const file = { ...base, callers: base.callers.map((c) => ({ ...c, accounts: ['BK-777'], ownsAccount: false })) };
  const first = await run(file, { sheets: releaseSheets, verdict: 'RELEASE' });
  assert.ok(types(first).includes('SEND_CODE'));
  assert.ok(!types(first).includes('RELEASE_FREEZE'));
  const sent = { ...file, actions: [action('code:BK-001:1', 'SEND_CODE', { account_id: 'BK-001' }, 'done')] };
  const second = await run(sent, { sheets: releaseSheets, verdict: 'RELEASE' });
  assert.ok(second.actions.some((a) => a.action.info === 'ONE_TIME_CODE'));
  const changedSim = { ...file, releaseTarget: { ...file.releaseTarget, facts: { simChangedHoursAgo: 5 } } };
  assert.ok(!types(await run(changedSim, { sheets: releaseSheets, verdict: 'RELEASE' })).includes('SEND_CODE'));
});

test('a refused confirmation is tried again only with new proof', async () => {
  const sheets = { BK: sheet({ confirm: [{ documentId: 'BK-T', evidence: ['POLICE_REPORT'], maxTotal: null, quote: 'q' }] }) };
  const freeze = { freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'TEMPORARY', status: 'ACTIVE', basis: 'BK-T', expiresAt: null };
  const police = { id: 'F-1', kind: 'POLICE_REPORT', accountId: null, info: 'POLICE_REPORT', text: 'GD' };
  const first = await run(caseFile({ freezes: [freeze], evidence: [police] }), { sheets });
  assert.deepEqual([first.actions[0].key, first.actions[0].action.evidence.toSorted()], ['confirm:FZ-1:BK-T', ['BK-100', 'F-1', 'TX-1']]);
  const refused = [action('confirm:FZ-1:BK-T', 'CONFIRM_FREEZE', first.actions[0].action, 'rejected', 'EVIDENCE_MISSING')];
  const same = await run(caseFile({ freezes: [freeze], evidence: [police], actions: refused }), { sheets });
  assert.ok(!types(same).includes('CONFIRM_FREEZE'));
  const more = await run(caseFile({ freezes: [freeze], evidence: [police, statement], actions: refused }), { sheets });
  assert.equal(more.actions[0].key, 'confirm:FZ-1:BK-T:2');
});

test('somebody asks about a relative without any amount: nothing to wait for', async () => {
  const [caller] = caseFile().callers;
  const about = (amounts) => caseFile({
    stolenTotal: 0, stolenTransfers: [], holders: [], asked: [{ info: 'TRANSACTION_ID', messageId: 'MSG-1', status: 'NONE', since: NOW }],
    callers: [{ ...caller, ownsAccount: false, reading: { ...caller.reading, aboutSomeoneElse: true, amounts } }],
  });
  assert.equal((await run(about([85_000]))).close, null);
  const closed = (await run(about([]))).close;
  assert.equal(closed.outcome, 'REJECTED');
  assert.match(closed.messageToCaller, /only share the details with the owner/);
});

// /analyze's score goes before the hand-made signals (D4, D6, D9 had none of them).
test('riskyHolder trusts /analyze involvement, then its factors, then the hand-made signals', async () => {
  const { riskyHolder } = await import('../src/services/pipeline/decide.js');
  const quiet = { accountAgeDays: 900, simChangedHoursAgo: null, newPayers: 0, movedOutWithinMinutes: null, dealtBefore: false };
  assert.equal(riskyHolder({ risk: quiet }), false);
  assert.equal(riskyHolder({ risk: { ...quiet, involvement: 'likely' } }), true);
  assert.equal(riskyHolder({ risk: { ...quiet, accountAgeDays: 5, simChangedHoursAgo: 10, involvement: 'unlikely' } }), false);
  assert.equal(riskyHolder({ risk: { ...quiet, factorsFor: [{ code: 'NEW_SENDER' }, { code: 'PASSED_ON' }] } }), true);
  assert.equal(riskyHolder({ risk: { ...quiet, factorsFor: [{ code: 'NEW_SENDER' }] } }), false);
});

// ---------- Found by the review ----------

const held = { freezeId: 'FZ-1', accountId: 'BK-100', amount: 20_000, kind: 'PERMANENT', status: 'ACTIVE', basis: 'BK-1', expiresAt: null };
const askedHow = (status, since = NOW) => [{ info: 'HOW_IT_HAPPENED', messageId: 'MSG-1', status, since }];
const minutesAgo = (n) => new Date(Date.parse(NOW) - n * 60_000).toISOString();
const undoSheets = { BK: sheet({ release: [entry('BK-R', { evidence: ['ACCOUNT_CHECK', 'STATEMENT'] })] }) };

test('the story is heard before a case with a freeze closes', async () => {
  const waiting = await run(caseFile({ freezes: [held], asked: askedHow('WAITING') }));
  assert.deepEqual([waiting.decision.action, waiting.close], ['WAIT', null]);
  const theft = await run(caseFile({ freezes: [held], asked: askedHow('AVAILABLE'), evidence: [statement] }));
  assert.equal(theft.close.outcome, 'RECOVERED');
});

test('no theft after all: our own freeze is lifted, then the case closes', async () => {
  const file = (extra = {}) => caseFile({ freezes: [held], asked: askedHow('AVAILABLE'), evidence: [statement], ...extra });
  const options = { sheets: undoSheets, verdict: 'NOT_THEFT' };
  const first = await run(file(), options);
  assert.deepEqual([first.decision.action, types(first), first.close], ['RELEASE', ['RELEASE_FREEZE'], null]);
  const sent = (status) => [action('release:FZ-1', 'RELEASE_FREEZE', first.actions[0].action, status)];
  assert.equal((await run(file({ actions: sent('sent') }), options)).decision.action, 'WAIT');
  const lifted = await run(file({ actions: sent('done'), freezes: [{ ...held, status: 'RELEASED' }] }), { ...options, verdict: 'THEFT' });
  assert.deepEqual([lifted.close.outcome, lifted.actions], ['REJECTED', []]);
  // The bank refused to lift it, so the money is still frozen: never tell the caller nothing is held.
  const refused = await run(file({ actions: sent('rejected') }), options);
  assert.equal(refused.close.outcome, 'RECOVERED');
  assert.ok(refused.decision.unsureAbout.some((u) => /officer/.test(u)));
  clearJudgements();
  const half = await run(file(), { ...options, confidence: 0.65 });
  assert.equal(half.close.outcome, 'RECOVERED', 'not sure enough to give the money back');
});

// Seen in test-7 / D2: after "I sent it myself" the light model said NOT_THEFT and we tried to lift a correct freeze.
test('lifting our own freeze needs the medium model to confirm', async () => {
  const file = caseFile({ freezes: [held], asked: askedHow('AVAILABLE'), evidence: [statement] });
  const byTier = (answers) => async ({ tier }) => ({
    data: { ...answers[tier], factorsFor: ['f'], factorsAgainst: [], unsureAbout: [], usedCorrections: [] },
  });
  clearJudgements();
  const overruled = await decide(file, { sheets: undoSheets, judge: byTier({
    light: { verdict: 'NOT_THEFT', confidence: 0.9 }, medium: { verdict: 'THEFT', confidence: 0.85 } }) });
  assert.ok(!types(overruled).includes('RELEASE_FREEZE'), 'medium says theft: the freeze stays');
  clearJudgements();
  const timid = await decide(file, { sheets: undoSheets, judge: byTier({
    light: { verdict: 'NOT_THEFT', confidence: 0.9 }, medium: { verdict: 'NOT_THEFT', confidence: 0.6 } }) });
  assert.ok(!types(timid).includes('RELEASE_FREEZE'), 'medium not sure: the freeze stays');
  clearJudgements();
  const agreed = await decide(file, { sheets: undoSheets, judge: byTier({
    light: { verdict: 'NOT_THEFT', confidence: 0.9 }, medium: { verdict: 'NOT_THEFT', confidence: 0.9 } }) });
  assert.deepEqual(types(agreed), ['RELEASE_FREEZE'], 'both agree, confidently: lift it');
});

test('money that was released is not frozen again', async () => {
  const plan = await run(caseFile({ freezes: [{ ...held, status: 'RELEASED' }] }));
  assert.deepEqual(freezes(plan), []);
});

test('"later" is not waited for forever, except for the police report', async () => {
  const file = (since) => ({ ...releaseFile({}, 8_000), asked: [{ info: 'SOURCE_OF_MONEY', messageId: 'MSG-1', status: 'LATER', since }] });
  assert.equal((await run(file(minutesAgo(10)), { sheets: releaseSheets, verdict: 'RELEASE' })).decision.action, 'WAIT');
  assert.equal((await run(file(minutesAgo(16)), { sheets: releaseSheets, verdict: 'RELEASE' })).decision.action, 'RELEASE');
  const police = [{ info: 'POLICE_REPORT', messageId: 'MSG-1', status: 'LATER', since: minutesAgo(30) }];
  const sheets = { BK: sheet({ freeze: [entry('BK-P', { evidence: ['POLICE_REPORT'] })] }) };
  assert.equal((await run(caseFile({ asked: police }), { sheets })).close, null);
});

test('a renewal does not count the same money twice', async () => {
  const sheets = { BK: sheet(), BZ: sheet() };
  const temporary = { ...held, kind: 'TEMPORARY' };
  const file = caseFile({
    stolenTotal: 50_000, holders: [holder(), holder({ accountId: 'BK-200', stillHere: 30_000 })],
    freezes: [temporary, { ...temporary, freezeId: null, status: 'REQUESTED' }],
    actions: [action('freeze:BK-100:2', 'REQUEST_FREEZE', { account_id: 'BK-100', amount: 20_000, basis: 'BK-1' }, 'sent')],
  });
  assert.deepEqual(freezes(await run(file, { sheets })).map((a) => [a.account_id, a.amount]), [['BK-200', 30_000]]);
});

test('at the end of the run a freeze under review saved nothing', async () => {
  const end = { freezes: [{ ...held, status: 'UNDER_REVIEW' }], deadlines: [{ kind: 'RUN_ENDS', at: NOW, passed: true }] };
  assert.equal((await run(caseFile(end))).close.outcome, 'LOST');
  const confirming = [action('confirm:FZ-1:BK-2', 'CONFIRM_FREEZE', { freeze_id: 'FZ-1' }, 'sent')];
  assert.equal((await run(caseFile({ ...end, actions: confirming }))).close.outcome, 'RECOVERED');
});

// ---------- Linked cases (O1) ----------

const linkTo = (extra = {}) => [{ caseId: 'case-2', accountId: 'BK-100', kind: 'THEFT', outcome: null, ...extra }];

test('a second victim allows a temporary freeze while unsure, never a permanent one', async () => {
  const sheets = { BK: sheet({ freeze: [entry('BK-T', { kind: 'TEMPORARY', temporaryMinutes: 30 }), entry('BK-1')] }) };
  const unsure = { sheets, verdict: 'UNSURE', confidence: 0.4 };
  assert.deepEqual(freezes(await run(caseFile(), unsure)), []);
  assert.deepEqual(freezes(await run(caseFile({ linkedCases: linkTo() }), unsure)).map((a) => a.basis), ['BK-T']);
  for (const outcome of ['REJECTED', 'DUPLICATE']) {
    assert.deepEqual(freezes(await run(caseFile({ linkedCases: linkTo({ outcome }) }), unsure)), []);
  }
});

test('the judge hears how many thefts reached an account, and nothing about those cases', async () => {
  const calls = [];
  await run(caseFile({ linkedCases: [...linkTo(), ...linkTo({ caseId: 'case-3', kind: 'RELEASE_REQUEST' })] }), { calls });
  assert.equal(calls[0].facts.holders[0].otherTheftsReachedIt, 1);
  assert.doesNotMatch(JSON.stringify(calls[0].facts), /case-[23]/);
  await run({ ...releaseFile({}, 8_000), linkedCases: linkTo({ accountId: 'BK-001' }) }, { sheets: releaseSheets, verdict: 'KEEP', calls });
  assert.equal(calls[1].facts.releaseTarget.otherTheftsReachedIt, 1);
});

// ---------- Money that went to a shop ----------

const LEFT = /already left|সরিয়ে ফেলা/;
const shopCase = (language = 'en', extra = {}) => {
  const [owner] = caseFile().callers;
  return caseFile({
    holders: [holder({ freezeLimit: 0, risk: { shop: 'yes' } })],
    callers: [{ ...owner, reading: { ...owner.reading, language } }],
    asked: [{ info: 'HOW_IT_HAPPENED', messageId: 'MSG-1', status: 'AVAILABLE', since: NOW }],
    evidence: [statement],
    ...extra,
  });
};
const runEnded = { deadlines: [{ kind: 'RUN_ENDS', at: NOW, passed: true }] };

test('a theft paid to a shop closes with the shop message and goes to an officer', async () => {
  for (const [language, words] of [['en', /shop or merchant account.*officer must review/], ['bn', /মার্চেন্ট অ্যাকাউন্টে.*পর্যালোচনা/]]) {
    for (const verdict of ['THEFT', 'UNSURE']) {
      clearJudgements();
      const plan = await run(shopCase(language), { verdict });
      assert.equal(plan.close.outcome, 'LOST');
      assert.match(plan.close.messageToCaller, words);
      assert.doesNotMatch(plan.close.messageToCaller, LEFT);
      assert.doesNotMatch(plan.close.messageToCaller, /BK-100/);
      assert.match(plan.close.reportToBank, /merchant account: BK-100 .*Not frozen by design; needs officer review/);
      assert.ok(plan.decision.unsureAbout.includes('The money is with a shop: an officer must review it.'));
    }
  }
});

test('no theft at a shop is rejected with the shop wording', async () => {
  for (const [language, words] of [['en', /did not show a theft.*officer must review/], ['banglish', /চুরির প্রমাণ পাওয়া যায়নি.*পর্যালোচনা/]]) {
    clearJudgements();
    const plan = await run(shopCase(language), { verdict: 'NOT_THEFT' });
    assert.equal(plan.close.outcome, 'REJECTED');
    assert.match(plan.close.messageToCaller, words);
    assert.doesNotMatch(plan.close.messageToCaller, /enough to hold|যথেষ্ট প্রমাণ/);
  }
});

test('at the end of the run a shop payment gets the shop message too', async () => {
  const plan = await run(shopCase('en', runEnded));
  assert.equal(plan.close.outcome, 'LOST');
  assert.match(plan.close.messageToCaller, /shop or merchant account/);
  assert.doesNotMatch(plan.close.messageToCaller, LEFT);
});

test('lost money that did not go to a shop keeps the old message', async () => {
  const plan = await run(caseFile({ cashedOut: 20_000, holders: [holder({ stillHere: 0 })], ...runEnded }));
  assert.equal(plan.close.outcome, 'LOST');
  assert.match(plan.close.messageToCaller, /already left/);
  assert.doesNotMatch(plan.close.reportToBank, /merchant/);
});

// ---------- Refused requests ----------

const refusedFreeze = (n, reason, extra = {}) =>
  action(`freeze:BK-100:${n}`, 'REQUEST_FREEZE', { account_id: 'BK-100', amount: 20_000, basis: 'BK-1', evidence: ['TX-1'], ...extra }, 'rejected', reason);
const approval = { id: 'AP-1', kind: 'APPROVAL', accountId: 'BK-100', info: null, text: null };
const approved = action('escalate:BK-100:1', 'ESCALATE', { account_id: 'BK-100', amount: 20_000, evidence: ['TX-1'] }, 'done');

test('over a limit we did not know: ask for approval, then send it along', async () => {
  const first = await run(caseFile({ actions: [refusedFreeze(1, 'OVER_LIMIT')] }));
  assert.deepEqual(types(first), ['ESCALATE']);
  const waiting = await run(caseFile({ actions: [refusedFreeze(1, 'OVER_LIMIT'), approved] }));
  assert.deepEqual([waiting.decision.action, waiting.actions], ['WAIT', []]);
  const second = await run(caseFile({ actions: [refusedFreeze(1, 'OVER_LIMIT'), approved], evidence: [approval] }));
  assert.deepEqual(freezes(second).map((a) => a.evidence), [['TX-1', 'AP-1']]);
  // Refused once more for another reason: the approval stays with the request.
  const withApproval = refusedFreeze(2, 'WRONG_CHANNEL', { evidence: ['TX-1', 'AP-1'] });
  const third = await run(caseFile({ actions: [refusedFreeze(1, 'OVER_LIMIT'), approved, withApproval], evidence: [approval] }));
  assert.deepEqual(freezes(third).map((a) => [a.evidence, a.channel]), [[['TX-1', 'AP-1'], 'NIGHT']]);
});

test('a bank that takes no second request is not waited for', async () => {
  const gone = await run(caseFile({ actions: [refusedFreeze(1, 'EVIDENCE_MISSING'), refusedFreeze(2, 'DUPLICATE_REQUEST')] }));
  assert.equal(gone.close.outcome, 'LOST');
  assert.ok(gone.decision.unsureAbout.some((note) => note.includes('only one request')));

  const half = { freezeId: 'FZ-1', accountId: 'BK-100', amount: 10_000, kind: 'PERMANENT', status: 'ACTIVE', basis: 'BK-1', expiresAt: null };
  const part = await run(caseFile({ freezes: [half], actions: [refusedFreeze(2, 'DUPLICATE_REQUEST', { amount: 10_000 })] }));
  assert.equal(part.close.outcome, 'PARTIAL');

  const open = action('freeze:BK-100:1', 'REQUEST_FREEZE', { account_id: 'BK-100', amount: 10_000, basis: 'BK-1', evidence: ['TX-1'] }, 'sent');
  const wait = await run(caseFile({ actions: [open, refusedFreeze(2, 'DUPLICATE_REQUEST', { amount: 10_000 })] }));
  assert.equal(wait.decision.action, 'WAIT'); // the first request still has no answer
});

test('a release refused because the freeze had ended: the money is free, and we say so', async () => {
  const file = releaseFile({}, 8_000);
  const answer = (reason) => [action('release:FZ-1', 'RELEASE_FREEZE', { freeze_id: 'FZ-1', evidence: ['ST-2'] }, 'rejected', reason)];
  const ended = await run({ ...file, actions: answer('FREEZE_ENDED') }, { sheets: releaseSheets, verdict: 'RELEASE' });
  assert.equal(ended.close.outcome, 'RELEASED');
  const refused = await run({ ...file, actions: answer('EVIDENCE_MISSING') }, { sheets: releaseSheets, verdict: 'RELEASE' });
  assert.equal(refused.close.outcome, 'RELEASE_REFUSED');
});
