import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from '../src/config.js';
import { estimateUsd } from '../src/services/llm.js';
import { extractFields, maskPhones, textQuality } from '../src/services/pdfText.js';

test('extractFields reads accounts, transfers, amounts and dates', () => {
  const fields = extractFields(
    'See OH-M05. Sent Tk 5,000 from NB-4471 to BC-1029 on 03/01/2027, ref TX-7043816. Fee 250 Tk. In force from 1 July 2023.',
  );
  assert.deepEqual(fields.accounts, ['NB-4471', 'BC-1029']);
  assert.deepEqual(fields.transferRefs, ['TX-7043816']);
  assert.deepEqual(fields.amounts, [5000, 250]);
  assert.deepEqual(fields.dates, ['2027-01-03', '2023-07-01']);
});

test('extractFields converts Bangla digits', () => {
  const fields = extractFields('৳৫,০০০ এবং ১২০০ টাকা, হিসাব DW-০০৯০, তারিখ ২০২৭-০১-০১, TX-৭০৪৩৮১৬');
  assert.deepEqual(fields.amounts, [5000, 1200]);
  assert.deepEqual(fields.accounts, ['DW-0090']);
  assert.deepEqual(fields.dates, ['2027-01-01']);
  assert.deepEqual(fields.transferRefs, ['TX-7043816']);
});

test('textQuality', () => {
  assert.equal(textQuality('A normal sentence about sending money. '.repeat(5), 1).ok, true);
  assert.equal(textQuality('আপনার হিসাব থেকে টাকা পাঠানো হয়েছে। '.repeat(5), 1).ok, true);
  assert.equal(textQuality('', 1).reason, 'too_little_text');
  assert.equal(textQuality('Short page text only. '.repeat(3), 4).reason, 'too_little_text');
  assert.equal(textQuality('abcdefgh\uE000\uE001 '.repeat(20), 1).reason, 'unprintable_characters');
  assert.equal(textQuality('evsjv†`k e¨vsK wnmve ©xtk '.repeat(20), 1).reason, 'legacy_font');
  assert.equal(textQuality('িহসাব েথেক টাকা িদন '.repeat(10), 1).reason, 'broken_bangla');
});

test('maskPhones', () => {
  assert.equal(maskPhones('call 01712345678'), 'call *********78');
});

test('estimateUsd uses per-million prices, unknown models as heavy', () => {
  assert.equal(estimateUsd('no-such-model', 1_000_000, 1_000_000), 11.25);
  if (config.GEMINI_MODEL_LIGHT && !config.GEMINI_PRICES_JSON) {
    assert.equal(estimateUsd(config.GEMINI_MODEL_LIGHT, 1_000_000, 1_000_000), 0.5);
  }
});
