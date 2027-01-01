// PART B (decision + action): O3, officer corrections of similar cases.
// Plain field matching, no LLM. A correction is guidance only: it can make a decision more careful or more urgent,
// and every action still has to pass checkPlan and the bank's rule sheet.
import { query } from '../../db.js';
import { addStep } from '../caseRecords.js';
import { fingerprintOf, similarCorrections } from '../correctionMatch.js';

const MATCH_AT = 0.6;
const ML_BONUS = 2;
const ML_WAIT_MS = 3000;

const EFFECTS = {
  SHOULD_NOT_FREEZE: 'CAUTION', WRONG_ACCOUNT: 'CAUTION', WRONG_RELEASE: 'CAUTION',
  MISSED_FREEZE: 'URGENCY', TOO_SLOW: 'URGENCY', WRONG_REFUSAL: 'URGENCY',
  WRONG_DOCUMENT: 'NOTE', WRONG_AMOUNT: 'NOTE', WRONG_OUTCOME: 'NOTE',
};
export const effectOf = (reasonCode) => EFFECTS[reasonCode] ?? 'NOTE';
export const REASON_CODES = Object.keys(EFFECTS);

const PREFIX = { 'BC-': 'BCB', 'DW-': 'DOEL', 'NB-': 'NEON', 'OH-': 'OHB', 'SK-': 'SKY' }; // as in migration 001
const uniq = (list) => [...new Set(list.filter(Boolean))];
const isUuid = (id) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id ?? '');

// ---------- The pattern of a case: no names, phone numbers or account ids ----------

const SCAMS = [
  ['OTP_OR_CODE', /\b(otp|code|pin)\b|ওটিপি|কোড|পিন/i],
  ['FAKE_OFFER', /\b(lottery|prize|scholarship|job|chakri|britti)\b|লটারি|পুরস্কার|চাকরি|বৃত্তি/i],
  ['FAKE_SELLER', /\b(order|ordered|delivery|product)\b|অর্ডার|ডেলিভারি|পণ্য/i],
  ['SIM_SWAP', /\bsim\b|সিম/i],
  ['IMPERSONATION', /\b(from|claim\w*|pretend\w*|posing as|posed as)\b[^.]{0,40}\b(bank|office|officer)\b|\b(bank|office) theke\b|\bofficer\b|ব্যাংক থেকে|অফিস থেকে|অফিসার/i],
];

export function scamTypeOf(caseFile) {
  const text = caseFile.callers.flatMap((c) => [c.text, c.reading?.summary]).join(' ');
  return SCAMS.find(([, words]) => words.test(text))?.[0] ?? 'OTHER';
}

const BANDS = ['UNDER_10K', '10K_25K', '25K_50K', '50K_100K', 'OVER_100K']; // 25k and 100k are bank limits
const bandOf = (amount) => BANDS[amount < 10_000 ? 0 : amount <= 25_000 ? 1 : amount <= 50_000 ? 2 : amount <= 100_000 ? 3 : 4];

// Transfer notes are free text: only their kind is kept, as a word that the ML service reads the same way.
const MEMOS = [
  ['salary', /salary|beton|wage|বেতন/i], ['tuition', /tuition|tution|semester|school|coaching|টিউশন|পড়া/i],
  ['rent', /\brent|bhara|vara|basa|ভাড়া|বাসা/i], ['family', /khoroch|remittance|family|খরচ/i],
  ['shop', /phone|stock|supplier|sales|bazar|shop|charger|বাজার|দোকান/i],
];

const number = (v) => (Number.isFinite(v) ? v : undefined);

// Only numbers, yes/no facts and fixed words of `risk` or `releaseTarget.facts`.
function safeFacts(facts = {}) {
  const memos = [facts.memos ?? [], facts.memo ?? []].flat().join(' ');
  return {
    accountAgeDays: number(facts.accountAgeDays),
    simChangedHoursAgo: number(facts.simChangedHoursAgo),
    newPayers: number(Array.isArray(facts.newPayers) ? facts.newPayers.length : facts.newPayers),
    movedOutWithinMinutes: number(facts.movedOutWithinMinutes),
    dealtBefore: typeof facts.dealtBefore === 'boolean' ? facts.dealtBefore : undefined,
    memos: MEMOS.filter(([, words]) => words.test(memos)).map(([word]) => word),
    regularIncome: (facts.regularIncome ?? []).filter((r) => Number.isInteger(r?.amount))
      .map((r) => ({ amount: r.amount, payer: '', months: Number.isInteger(r.months) ? r.months : 0, memo: '' })),
    involvement: ['likely', 'unclear', 'unlikely'].includes(facts.involvement) ? facts.involvement : undefined,
    shop: ['yes', 'uncertain', 'no'].includes(facts.shop) ? facts.shop : undefined,
  };
}

const hasSign = (list, code) => (list ?? []).some((f) => f?.code === code);

/** What is saved in corrections.fingerprint, and what a later case is compared with. */
export function patternOf(caseFile, decision, { accountId, bankId, documentId = null } = {}) {
  const print = fingerprintOf(caseFile, decision, accountId);
  const raw = print.facts;
  const facts = safeFacts(raw);
  return {
    ...print,
    bankId: bankId ?? print.bankId,
    facts,
    documentId,
    scamType: scamTypeOf(caseFile),
    amountBand: bandOf(print.amount),
    evidence: uniq(caseFile.evidence.map((e) => e.kind)).sort(),
    involvement: facts.involvement ?? null,
    signs: {
      knownSender: facts.dealtBefore === true || hasSign(raw.factorsAgainst, 'KNOWN_SENDER'),
      steadyShop: facts.shop === 'yes',
      simChanged: (facts.simChangedHoursAgo ?? Infinity) <= 72 || hasSign(raw.factorsFor, 'SIM_CHANGED'),
      newAccount: (facts.accountAgeDays ?? Infinity) < 30,
    },
  };
}

// ---------- Matching ----------

const typeOfCase = (caseKind) => (caseKind === 'RELEASE_REQUEST' ? 'release' : 'freeze');
const FREEZE_TYPE = ['FREEZE', 'CONFIRM', 'KEEP_FREEZE', 'ESCALATE'];

const familyOf = (action) =>
  (FREEZE_TYPE.includes(action) ? 'freeze' : action === 'RELEASE' ? 'release' : action === 'CLOSE' ? 'close' : null);

// Which later decisions a correction is about. Asking, waiting and closing are also ways of not freezing (or of not
// releasing), so "you should have frozen" on a closed case counts at the next freeze decision too.
function familiesOf({ decision, caseKind }) {
  if (familyOf(decision) === 'close') return ['close', typeOfCase(caseKind)];
  return [familyOf(decision) ?? typeOfCase(caseKind)];
}

const SIGN_WORDS = { knownSender: 'a known sender', steadyShop: 'a steady shop', simChanged: 'a recent SIM change', newAccount: 'a new account' };

// The points of one earlier pattern against one of the current case. A fact that both cases lack says nothing.
function compare(earlier, current, documents, mlSays) {
  let score = 0;
  let max = 0;
  let standsOut = Boolean(mlSays);
  const matchedOn = [];
  const field = (points, got, words) => {
    max += points;
    score += got;
    if (got && words) matchedOn.push(words);
  };
  if (earlier.documentId) field(3, documents.has(earlier.documentId) ? 3 : 0, 'the same rule document');
  if (earlier.scamType !== 'OTHER' || current.scamType !== 'OTHER') {
    const same = earlier.scamType === current.scamType;
    field(2, same ? 2 : 0, 'the same kind of scam');
    standsOut ||= same;
  }
  if (earlier.involvement || current.involvement) {
    const same = earlier.involvement === current.involvement;
    field(2, same ? 2 : 0, 'the same involvement estimate');
    standsOut ||= same && current.involvement !== 'unclear';
  }
  for (const [sign, words] of Object.entries(SIGN_WORDS)) {
    const a = earlier.signs?.[sign];
    const b = current.signs[sign];
    if (a || b) field(1, a && b ? 1 : 0, words);
    standsOut ||= Boolean(a && b);
  }
  const apart = Math.abs(BANDS.indexOf(earlier.amountBand) - BANDS.indexOf(current.amountBand));
  field(1, apart === 0 ? 1 : apart === 1 ? 0.5 : 0, 'a similar amount');
  const sameEvidence = (earlier.evidence ?? []).join() === current.evidence.join();
  field(1, sameEvidence && current.evidence.length ? 1 : 0, 'the same evidence');
  if (mlSays) score = Math.min(max, score + ML_BONUS);
  return { share: score / max, standsOut, matchedOn: uniq([...matchedOn, ...(mlSays ?? [])]) };
}

// The banks of the accounts being decided on, and of the callers.
function banksOf(caseFile, family) {
  const bankOfId = (id) => caseFile.holders.find((h) => h.accountId === id)?.bankId ?? PREFIX[id?.slice(0, 3)];
  const accounts = family === 'release'
    ? [caseFile.releaseTarget?.accountId]
    : [...caseFile.holders.map((h) => h.accountId), ...caseFile.freezes.map((f) => f.accountId)];
  return { account: uniq(accounts.map(bankOfId)), caller: uniq(caseFile.callers.map((c) => c.bankId)) };
}

// The documents that govern this case now: the bank's rule sheet, and what existing freezes were asked under.
function documentsOf(caseFile, sheets) {
  const entries = Object.values(sheets).flatMap((s) => [...(s?.freeze ?? []), ...(s?.confirm ?? []), ...(s?.release ?? [])]);
  return new Set(uniq([
    ...entries.map((e) => e.documentId), ...caseFile.freezes.map((f) => f.basis), caseFile.releaseTarget?.facts?.basis,
  ]));
}

const holdersFor = (caseFile, bankId, side) => {
  if (caseFile.kind === 'RELEASE_REQUEST' && caseFile.releaseTarget) return [caseFile.releaseTarget.accountId];
  const ids = caseFile.holders.filter((h) => side === 'caller' || h.bankId === bankId).map((h) => h.accountId);
  return ids.length ? ids : [undefined];
};

async function candidatesFor(caseFile, banks) {
  const { rows } = await query(
    `SELECT c.id, c.bank_id, c.reason, c.kind, c.reason_code, c.document_id, c.fingerprint
     FROM corrections c
     WHERE c.verdict = 'WRONG' AND NOT c.stale AND c.bank_id = ANY($1::text[]) AND c.fingerprint IS NOT NULL
       AND (c.document_id IS NULL OR (
         EXISTS (SELECT 1 FROM documents d WHERE d.id = c.document_id AND d.status = 'current'
                 AND (d.run_pk IS NULL OR d.run_pk = $2::uuid))
         AND NOT EXISTS (SELECT 1 FROM documents w WHERE w.id = c.document_id AND w.run_pk = $2::uuid AND w.status = 'withdrawn')))
     ORDER BY c.created_at DESC LIMIT 500`,
    [banks, isUuid(caseFile.runPk) ? caseFile.runPk : null],
  );
  return rows;
}

let mlDown = false;

// The ML matcher's opinion on the same candidates: id -> its words. Never fails and never holds up a decision long.
async function askMatcher(caseFile, action, rows) {
  const words = new Map();
  try {
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('no answer in time')), ML_WAIT_MS);
    });
    const asked = Promise.all(uniq(rows.map((r) => r.bank_id)).map((bankId) =>
      similarCorrections(caseFile, action, { bankId, ids: rows.filter((r) => r.bank_id === bankId).map((r) => r.id) })));
    const answers = await Promise.race([asked, late]).finally(() => clearTimeout(timer));
    for (const match of answers.flat()) words.set(match.id, match.matchedOn);
    mlDown = false;
  } catch (err) {
    if (!mlDown) console.error('ML correction matcher unavailable, matching by fields only:', err.message);
    mlDown = true;
  }
  return words;
}

const isMissingColumn = (err) => err.code === '42703'; // migration 004 not applied

const opposite = (matches) => matches.some((m) => m.effect === 'CAUTION') && matches.some((m) => m.effect === 'URGENCY');

/**
 * @returns {Promise<object[]>} at most 2, best first: { id, reason, kind, matchedOn, effect, documentId, bankId, conflict? }
 */
export async function findSimilarCorrections(caseFile, action, { sheets = {} } = {}) {
  const family = familyOf(action);
  if (!family) return [];
  const banks = banksOf(caseFile, family);
  if (!banks.account.length && !banks.caller.length) return [];
  let rows;
  try {
    rows = await candidatesFor(caseFile, uniq([...banks.account, ...banks.caller]));
  } catch (err) {
    if (isMissingColumn(err)) return [];
    throw err;
  }
  // Same bank in the same role: a lesson about its account, or about a customer of theirs who reported.
  rows = rows.filter(({ bank_id: bankId, fingerprint: print }) =>
    print.caseKind === caseFile.kind && familiesOf(print).includes(family)
    && banks[print.side === 'caller' ? 'caller' : 'account'].includes(bankId));
  if (!rows.length) return [];

  const documents = documentsOf(caseFile, sheets);
  const ml = await askMatcher(caseFile, action, rows);
  const matches = rows.map((row, newest) => {
    const print = row.fingerprint;
    const results = holdersFor(caseFile, row.bank_id, print.side).map((accountId) =>
      compare(print, patternOf(caseFile, action, { accountId }), documents, ml.get(row.id)));
    return { row, newest, ...results.sort((a, b) => b.share - a.share)[0] };
  })
    .filter((m) => m.standsOut && m.share >= MATCH_AT)
    .sort((a, b) => b.share - a.share || a.newest - b.newest)
    .slice(0, 2)
    .map(({ row, matchedOn }) => ({
      id: row.id, reason: row.reason, kind: row.kind ?? row.reason_code, matchedOn, effect: effectOf(row.reason_code),
      documentId: row.document_id, bankId: row.bank_id,
    }));
  return opposite(matches) ? matches.map((m) => ({ ...m, conflict: true })) : matches;
}

// ---------- Guidance ----------

/**
 * Applies the matches to a draft plan and returns the verdict to go on with.
 * It can only lower a verdict to UNSURE, set `plan.urgent` and add a doubt.
 */
export function applyCorrectionGuidance(plan, matches, verdict) {
  const applied = matches.filter((m) => m.effect);
  if (!applied.length) return verdict;
  plan.corrections = [...new Map([...(plan.corrections ?? []), ...applied].map((m) => [m.id, m])).values()];
  const doubt = (text) => {
    if (!plan.doubts.includes(text)) plan.doubts.push(text);
  };
  if (applied.some((m) => m.conflict)) {
    doubt('Officer corrections of similar cases contradict each other.');
    return verdict;
  }
  if (applied.some((m) => m.effect === 'URGENCY')) plan.urgent = true;
  if (applied.some((m) => m.effect === 'CAUTION')) {
    doubt('An officer correction of a similar case asks for caution.');
    if (verdict === 'THEFT' || verdict === 'RELEASE') {
      // Only the story is doubted: the bank rule's complete confirm proof still lets a freeze become permanent.
      plan.cautionCapped = true;
      return 'UNSURE';
    }
  }
  return verdict;
}

// ---------- The timeline ----------

const IN_WORDS = {
  CAUTION: 'Handled more carefully: more proof is asked for, and a freeze becomes permanent only once the bank rule\'s full proof is in.',
  URGENCY: 'Marked urgent: the account is watched and missing proof is asked for at once. Bank rules still decide what can be frozen.',
  NOTE: 'Shown to the AI judge and the officer only. No step changes because of it.',
};
const CONFLICT = 'Officer corrections of similar cases contradict each other, so none of them changes this decision.';

/** One step per case and correction, and the case is noted on the correction. */
export async function recordInfluence(caseId, match) {
  const { rows } = await query(
    "SELECT 1 FROM case_steps WHERE case_id = $1 AND data -> 'correction' ->> 'id' = $2 LIMIT 1",
    [caseId, match.id],
  );
  if (rows[0]) return;
  const { id, reason, effect, matchedOn, conflict = false, bankId, documentId } = match;
  await addStep(caseId, {
    actor: 'ai',
    title: `Influenced by correction ${id.slice(0, 8)}`,
    detail: `${reason} ${conflict ? CONFLICT : IN_WORDS[effect]}`,
    documentId,
    unsure: conflict,
    bankId,
    data: { correction: { id, reason, effect, matchedOn, conflict } },
  });
  await query(
    'UPDATE corrections SET applied_in = array_append(applied_in, $2::uuid) WHERE id = $1 AND NOT $2::uuid = ANY(applied_in)',
    [id, caseId],
  );
}

/** Called after a library sync: a correction about a replaced or withdrawn document no longer applies. */
export async function markStaleCorrections() {
  try {
    await query(
      `UPDATE corrections c SET stale = true WHERE NOT c.stale AND EXISTS (
         SELECT 1 FROM documents d WHERE d.id = c.document_id AND d.run_pk IS NULL AND d.status IN ('replaced', 'withdrawn'))`,
    );
  } catch (err) {
    if (!isMissingColumn(err)) throw err;
  }
}
