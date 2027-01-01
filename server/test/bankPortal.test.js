import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pool, query } from '../src/db.js';
import { noticeBody } from '../src/routes/bankPortal.js';
import * as portal from '../src/services/bankPortal.js';

after(() => pool.end());

const banks = [
  { id: 'NEON', name: 'Neon Bank', account_prefix: 'NB-' },
  { id: 'DOEL', name: 'Doel Wallet', account_prefix: 'DW-' },
];

const view = () => ({
  case: { title: 'Rahim lost money', summary: 'DW-0090 to NB-4471', unsureAbout: [], messageToCaller: null, reportToBank: null },
  steps: [
    { title: 'Freeze DW-0090', detail: 'Rahim, 01712345678', result: null, evidenceIds: ['DW-0090', 'TX-1'], data: null },
    { title: 'Checked', detail: 'opened yesterday', result: 'NB-4471', evidenceIds: [], data: { bankId: 'DOEL', factorsFor: ['new'] } },
  ],
  messages: [
    { bankId: 'DOEL', customerName: 'Rahim', text: 'from DW-0090', transferRef: 'TX-1', attachments: [], reply: null },
    { bankId: 'NEON', customerName: 'Karim', text: 'my NB-4471', transferRef: null, attachments: [], reply: null },
  ],
  freezes: [{ accountId: 'NB-4471', bankId: 'NEON', status: 'ACTIVE' }],
  trail: { hops: [{ from: 'DW-0090', fromBank: 'DOEL', to: 'NB-4471', toBank: 'NEON' }] },
  links: [],
});

test("another bank's customers and accounts are hidden, our own are not", () => {
  const out = portal.redactCaseView(view(), { bankId: 'NEON', banks });
  assert.equal(out.case.title, 'Doel Wallet customer lost money');
  assert.equal(out.case.summary, 'DW-••90 to NB-4471');
  assert.deepEqual(out.messages.map((m) => m.customerName), ['Doel Wallet customer', 'Karim']);
  assert.equal(out.messages[0].text, 'from DW-••90');
  assert.equal(out.messages[0].transferRef, 'TX-1');
  assert.equal(out.messages[1].text, 'my NB-4471');
  assert.deepEqual(out.steps[0].evidenceIds, ['DW-••90', 'TX-1']);
  assert.ok(!out.steps[0].detail.includes('Rahim') && !out.steps[0].detail.includes('01712345678'));
  assert.equal(out.steps[1].data, null);
  assert.equal(out.steps[1].detail, 'Doel Wallet details are hidden');
  assert.equal(out.trail.hops[0].from, 'DW-••90');
  assert.deepEqual(out.visibility, {
    hiddenFields: ['accountIds', 'customerName', 'steps.detail'],
    reason:
      "Doel Wallet's customer details are hidden from Neon Bank. You see amounts and hops because the money passed through a Neon account.",
  });
});

test('nothing hidden when the case is only about us', () => {
  const own = { ...view(), steps: [], messages: [], freezes: [], trail: null };
  own.case.title = own.case.summary = 'NB-4471';
  const { visibility } = portal.redactCaseView(own, { bankId: 'NEON', banks });
  assert.deepEqual(visibility.hiddenFields, []);
});

test('account masking keeps the bank letters and the end', () => {
  assert.equal(portal.maskAccount('DW-1234567'), 'DW-••67');
  assert.equal(portal.maskAccount('DW-C12'), 'DW-••12');
});

test('trail from both investigation shapes, with frozen hops', () => {
  const freezes = [{ accountId: 'NB-4471', status: 'ACTIVE' }];
  const transfer = { ref: 'TX-1', from: 'DW-0090', to: 'NB-4471', amount: 5, at: 'x' };
  const expected = { hops: [{ ...transfer, fromBank: 'DOEL', toBank: 'NEON', frozen: true }] };
  assert.deepEqual(portal.buildTrail({ stolenTransfers: [transfer], holders: [] }, freezes, banks), expected);
  assert.deepEqual(portal.buildTrail({ hops: [transfer] }, freezes, banks), expected);
  assert.equal(portal.buildTrail(null, freezes, banks), null);
});

test('run filter', () => {
  assert.deepEqual(portal.parseRunFilter(undefined), { mode: 'latest' });
  assert.deepEqual(portal.parseRunFilter('all'), { mode: 'all' });
  assert.deepEqual(portal.parseRunFilter('R-3'), { mode: 'run', runId: 'R-3' });
  assert.equal(portal.parseRunFilter('3'), null);
  assert.equal(portal.parseRunFilter(['R-1']), null);
});

test('notice validation', () => {
  assert.ok(noticeBody.safeParse({ title: 't', body: 'b' }).success);
  for (const bad of [{ title: ' ', body: 'b' }, { title: 'x'.repeat(121), body: 'b' }, { title: 't', body: 'x'.repeat(601) }, {}]) {
    assert.ok(!noticeBody.safeParse(bad).success);
  }
});

test('queries: scope by bank and run, case detail, notices', async () => {
  const addRun = async (runId) =>
    (await query("INSERT INTO runs (city_fp, source, run_id) VALUES ('fp', 'test_runner', $1) RETURNING id", [runId])).rows[0].id;
  const runPk = await addRun('R-7');
  await addRun('R-0');
  const caseId = (
    await query("INSERT INTO cases (run_pk, title, banks, flags) VALUES ($1, 'T', '{NEON}', '{urgent}') RETURNING id", [runPk])
  ).rows[0].id;
  await query("INSERT INTO case_steps (case_id, actor, title, confidence) VALUES ($1, 'ai', 'S', 0.5)", [caseId]);
  await query(
    "INSERT INTO freezes (run_pk, case_id, bank_id, account_id, amount, status) VALUES ($1, $2, 'DOEL', 'DW-0090', 10, 'ACTIVE')",
    [runPk, caseId],
  );

  const listed = await portal.listCases('NEON', { status: 'open', flag: 'urgent', filter: { mode: 'latest' } });
  assert.equal(listed.runId, 'R-7');
  assert.deepEqual(listed.cases.map((c) => c.id), [caseId]);
  assert.equal((await portal.listCases('SKY', { filter: { mode: 'all' } })).cases.length, 0);

  const detail = await portal.getCase('NEON', caseId);
  assert.equal(detail.steps[0].confidence, 0.5);
  assert.equal(detail.freezes[0].accountId, 'DW-••90');
  assert.equal(await portal.getCase('SKY', caseId), null);
  assert.equal((await portal.listFreezes('NEON', {})).length, 1);
  assert.equal((await portal.listFreezes('DOEL', { status: 'ACTIVE' }))[0].accountId, 'DW-0090');

  const notice = await portal.createNotice('NEON', null, { title: 'A', body: 'B' });
  assert.equal(await portal.replaceNotice('SKY', notice.id, { title: 'x', body: 'y' }), undefined);
  assert.equal((await portal.replaceNotice('NEON', notice.id, { title: 'C', body: 'D' })).title, 'C');
  assert.equal(await portal.deleteNotice('NEON', notice.id), true);
  assert.equal(await portal.deleteNotice('NEON', notice.id), false);
  assert.deepEqual(await portal.listNotices('NEON'), []);
});

test('a linked case shows its details only to a bank that it concerns', async () => {
  const { rows: [{ id: runPk }] } = await query("INSERT INTO runs (city_fp, source, run_id) VALUES ('fp', 'test_runner', 'R-8') RETURNING id");
  const add = async (ref, banks) => (await query(
    `INSERT INTO cases (run_pk, city_case_id, title, kind, banks, amount_at_stake, investigation)
     VALUES ($1, $2, 'Theft: 10 taka', 'THEFT', $3, 10, '{"trail":{"hops":[{"ref":"TX-1","from":"DW-0090","to":"NB-4471","amount":10}]}}') RETURNING id`,
    [runPk, ref, banks])).rows[0].id;
  const a = await add('K-1', ['NEON', 'DOEL']);
  const b = await add('K-2', ['NEON', 'SKY']);
  const [low, high] = [a, b].sort();
  await query("INSERT INTO case_links VALUES ($1, $2, 'NB-4471', 'Stolen money of both cases reached NB-4471.')", [low, high]);

  const neon = await portal.getCase('NEON', a);
  assert.deepEqual(neon.links, [{
    accountId: 'NB-4471', reason: 'Stolen money of both cases reached NB-4471.', caseId: b, cityCaseId: 'K-2', title: 'Theft: 10 taka',
    kind: 'THEFT', status: 'open', outcome: null, amountAtStake: 10,
  }]);
  assert.equal(neon.trail.hops[0].otherCases, 1);
  const [link] = (await portal.getCase('DOEL', a)).links;
  assert.deepEqual([link.accountId, link.caseId, link.cityCaseId, link.title, link.amountAtStake], ['NB-••71', null, null, null, null]);
  assert.ok(!JSON.stringify(link).includes('NB-4471'));
});
