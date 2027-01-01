import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

// No network: the model is a stub behind fetch.
Object.assign(process.env, { GEMINI_API_KEY: 'test-only-key', GEMINI_MODEL_MEDIUM: 'test-medium' });
const { query, pool } = await import('../src/db.js');
const { buildRuleSheet, clearRuleSheets, getRuleSheet, missingBases, validateSheet } = await import(
  '../src/services/pipeline/ruleSheet.js'
);

const doc = (id, bankId, extra = {}) => [
  id,
  { id, bankId, issuer: bankId ?? 'CITY', appliesToAll: !bankId, status: 'current', body: '', ...extra },
];
const freeze = (documentId, extra = {}) => ({
  documentId,
  evidence: ['TRACE'],
  quote: 'q',
  maxTotal: null,
  maxPerRequest: null,
  oneRequestPerAccount: false,
  approvalAbove: null,
  channel: null,
  temporaryMinutes: null,
  kind: null,
  appliesAbove: null,
  appliesUpTo: null,
  ...extra,
});
const sheet = (parts) => ({ freeze: [], confirm: [], release: [], notes: [], ...parts });

test('unknown, foreign, off-topic and replaced documents are dropped with a note', () => {
  const documents = new Map([
    doc('OH-M05', 'OHB'),
    doc('BC-M04', 'BCB'),
    doc('FC-02', null, { issuer: 'Byte City Fraud Control Council', appliesToAll: false, bankId: 'OHB' }),
    doc('OH-M01', 'OHB', { status: 'replaced' }),
    doc('OH-C99', 'OHB', { status: 'off_topic' }),
  ]);
  const ids = ['OH-M05', 'BC-M04', 'FC-02', 'OH-M01', 'OH-C99', 'MADE-UP'];
  const result = validateSheet(sheet({ freeze: ids.map((id) => freeze(id)) }), { bankId: 'OHB', documents });
  assert.deepEqual(result.freeze.map((e) => e.documentId), ['OH-M05']);
  assert.equal(result.notes.length, 5);
});

test('older evidence names are mapped and an unknown one drops the entry', () => {
  const documents = new Map([doc('NB-M03', 'NEON')]);
  const result = validateSheet(
    sheet({
      freeze: [freeze('NB-M03', { evidence: ['TRANSFER_RECORD', 'VICTIM_STATEMENT', 'HOW_IT_HAPPENED', 'TRACE'] })],
      release: [{ documentId: 'NB-M03', evidence: ['ONE_TIME_CODE'], quote: 'q' }],
    }),
    { bankId: 'NEON', documents },
  );
  assert.deepEqual(result.freeze[0].evidence, ['TRACE', 'STATEMENT']);
  assert.equal(result.release.length, 0);
  const noProof = validateSheet(sheet({ freeze: [freeze('NB-M03', { evidence: [] })] }), { bankId: 'NEON', documents });
  assert.equal(noProof.freeze.length, 0);
});

test('a city-wide document is a basis only when the bank has no rule', () => {
  const documents = new Map([doc('SK-M01', 'SKY'), doc('CN-01', null)]);
  const context = { bankId: 'SKY', documents };
  const both = validateSheet(
    sheet({ freeze: [freeze('CN-01'), freeze('SK-M01')], confirm: [{ documentId: 'CN-01', evidence: [], quote: 'q' }] }),
    context,
  );
  assert.deepEqual(both.freeze.map((e) => e.documentId), ['SK-M01']);
  assert.equal(both.confirm.length, 0);
  const alone = validateSheet(sheet({ freeze: [freeze('CN-01')] }), context);
  assert.equal(alone.freeze.length, 1);
  assert.match(alone.notes[0], /no rule of its own/);
});

test('a document that only adds a channel becomes a restriction on the allowing one', () => {
  const documents = new Map([doc('OH-M05', 'OHB'), doc('OH-C07', 'OHB', { body: 'Cite OH-M05 as the basis.' })]);
  const channel = { value: 'NIGHT', from: '23:30', to: '6:00' };
  const result = validateSheet(
    sheet({ freeze: [freeze('OH-C07', { channel }), freeze('OH-M05', { approvalAbove: null })] }),
    { bankId: 'OHB', documents },
  );
  assert.equal(result.freeze.length, 1);
  assert.equal(result.freeze[0].documentId, 'OH-M05');
  assert.deepEqual(result.freeze[0].channel, { value: 'NIGHT', from: '23:30', to: '06:00' });
});

let calls = 0;
const realFetch = globalThis.fetch;

before(async () => {
  await query(
    `INSERT INTO documents (id, bank_id, issuer, title, effective, status, body, doc_type)
     VALUES ('SK-M01', 'SKY', 'SKY', 'Guide', '2026-06-01', 'current', 'Send a trace.', 'manual')`,
  );
  await query(
    `INSERT INTO rule_cards (document_id, bank_id, topic, action, evidence_required, quote, effective, doc_type)
     VALUES ('SK-M01', 'SKY', 'freeze', 'REQUEST_FREEZE', '{TRANSFER_RECORD}', 'Send a trace.', '2026-06-01', 'manual')`,
  );
  globalThis.fetch = async () => {
    calls++;
    const text = JSON.stringify(sheet({ freeze: [freeze('SK-M01')] }));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
  };
});

after(async () => {
  globalThis.fetch = realFetch;
  await pool.end();
});

test('a sheet is built once, and clearRuleSheets drops only what it names', async () => {
  const first = await getRuleSheet('SKY');
  assert.deepEqual(first.sourceDocuments, ['SK-M01']);
  assert.equal(await getRuleSheet('SKY'), first);
  assert.equal(calls, 1);

  clearRuleSheets('BCB');
  assert.equal(await getRuleSheet('SKY'), first);

  // Dropped from memory: the stored copy still fits the same documents, so no new model call.
  clearRuleSheets('SKY');
  const again = await getRuleSheet('SKY');
  assert.notEqual(again, first);
  assert.deepEqual(again.freeze, first.freeze);
  assert.equal(calls, 1);

  await buildRuleSheet('SKY');
  assert.equal(calls, 2);
});

test('a changed rule card makes the stored sheet stale', async () => {
  await query("UPDATE rule_cards SET quote = 'Send a trace and a statement.' WHERE document_id = 'SK-M01'");
  clearRuleSheets();
  const before = calls;
  await getRuleSheet('SKY');
  assert.equal(calls, before + 1);
});

test('the basis moves to the named document, and a left-out freeze rule is reported', () => {
  const documents = new Map([
    doc('OH-M05', 'OHB', { hasFreezeRule: true }),
    doc('OH-C07', 'OHB', { body: 'Cite OH-M05 as the basis.', hasFreezeRule: true, hasChannelRule: true }),
    doc('NB-X', 'OHB', { hasFreezeRule: true }),
  ]);
  const channel = { value: 'NIGHT', from: '23:30', to: '06:00' };
  const result = validateSheet(sheet({ freeze: [freeze('OH-C07', { channel })] }), { bankId: 'OHB', documents });
  assert.deepEqual(result.freeze.map((e) => e.documentId), ['OH-M05']);
  assert.deepEqual(missingBases(result, documents), ['NB-X']);
});

test('code settles the 24-hour clock and the kind of freeze', () => {
  const documents = new Map([doc('OH-M05', 'OHB', { body: 'রাত **11:30** থেকে সকাল 6:00' })]);
  const channel = { value: 'NIGHT', from: '11:30', to: '6:00' };
  const [entry] = validateSheet(sheet({ freeze: [freeze('OH-M05', { channel, kind: 'TEMPORARY' })] }), {
    bankId: 'OHB',
    documents,
  }).freeze;
  assert.equal(entry.channel.from, '23:30');
  assert.equal(entry.kind, 'PERMANENT');
});
