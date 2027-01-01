/**
 * ILLUSTRATION ONLY. Every number, decision, message and account here is invented for the "ML preview (sample)" page.
 * None of it comes from a real run, and no model has been trained.
 * client/CLAUDE.md forbids placeholder data in the real app; this file is the explicit, labelled exception the
 * user asked for. Nothing outside features/mlDemo and pages/demo may import it, and it never calls the API.
 */

// The pattern fields are the ones officer corrections already keep (server/src/services/pipeline/corrections.js).
export const FIELDS = [
  ['bank', 'Bank', ['BCB', 'DOEL', 'NEON', 'OHB', 'SKY']],
  ['scam', 'Scam type', ['OTP_OR_CODE', 'FAKE_OFFER', 'FAKE_SELLER', 'SIM_SWAP', 'IMPERSONATION', 'OTHER']],
  ['band', 'Amount band', ['UNDER_10K', '10K_25K', '25K_50K', '50K_100K', 'OVER_100K']],
  ['evidence', 'Evidence kinds', ['TRACE', 'ACCOUNT_CHECK', 'STATEMENT', 'POLICE_REPORT', 'APPROVAL', 'FILE']],
  ['involvement', 'Involvement', ['likely', 'unclear', 'unlikely']],
  ['sign', 'Sign flags', ['knownSender', 'steadyShop', 'simChanged', 'newAccount']],
]

export const WORDS = {
  OTP_OR_CODE: 'OTP or code', FAKE_OFFER: 'Fake offer', FAKE_SELLER: 'Fake seller', SIM_SWAP: 'SIM swap', IMPERSONATION: 'Impersonation', OTHER: 'Other',
  UNDER_10K: 'under 10,000', '10K_25K': '10,000–25,000', '25K_50K': '25,000–50,000', '50K_100K': '50,000–100,000', OVER_100K: 'over 1,00,000',
  TRACE: 'Money trace', ACCOUNT_CHECK: 'Account check', STATEMENT: 'Statement', POLICE_REPORT: 'Police report', APPROVAL: 'Approval', FILE: 'File',
  likely: 'likely', unclear: 'unclear', unlikely: 'unlikely',
  knownSender: 'Known sender', steadyShop: 'Steady shop', simChanged: 'SIM changed within 72 h', newAccount: 'Account under 30 days',
}

export const columnsOf = (pattern) =>
  FIELDS.flatMap(([field, , values]) => values.map((value) => ({
    key: `${field}:${value}`,
    field,
    value,
    on: [pattern[field]].flat().includes(value) ? 1 : 0,
  })))

/** Invented weights of two logistic regressions. Positive pushes towards "an officer would call this wrong". */
export const MODELS = {
  freeze: {
    label: 'Freeze decisions',
    intercept: -1.3,
    weights: {
      'sign:knownSender': [1.3, 'The sender is already known to the account'],
      'sign:steadyShop': [1.1, 'The account is a steady shop'],
      'involvement:unlikely': [1.0, 'The holder was judged unlikely to be involved'],
      'sign:simChanged': [-0.9, 'SIM changed less than 72 hours ago'],
      'scam:FAKE_SELLER': [0.6, 'The story is a fake seller'],
      'involvement:likely': [-0.6, 'The holder was judged likely to be involved'],
      'sign:newAccount': [-0.5, 'The account is less than 30 days old'],
      'evidence:POLICE_REPORT': [-0.3, 'A police report is attached'],
      'scam:SIM_SWAP': [-0.2, 'The story is a SIM swap'],
      'bank:NEON': [0.1, 'The account is at NEON'],
      'evidence:ACCOUNT_CHECK': [-0.1, 'The account was checked'],
    },
    reviewed: 241, wrong: 58, heldOut: 48, modelRight: 38, alwaysRight: 37,
    // [what the model said, held-out decisions in that group, how many officers marked wrong]
    calibration: [['0–20%', 27, 3], ['20–50%', 14, 4], ['50–100%', 7, 4]],
  },
  release: {
    label: 'Release decisions',
    intercept: -1.1,
    weights: {
      'sign:simChanged': [1.2, 'SIM changed less than 72 hours ago'],
      'sign:knownSender': [-1.0, 'The sender is already known to the account'],
      'involvement:likely': [1.0, 'The holder was judged likely to be involved'],
      'sign:newAccount': [0.8, 'The account is less than 30 days old'],
      'sign:steadyShop': [-0.7, 'The account is a steady shop'],
      'evidence:STATEMENT': [-0.6, 'A statement supports the request'],
      'band:OVER_100K': [0.4, 'The amount is over 1,00,000'],
      'evidence:POLICE_REPORT': [0.3, 'A police report is attached'],
    },
    reviewed: 71, wrong: 13, heldOut: 14, modelRight: 11, alwaysRight: 11,
    calibration: [['0–20%', 8, 1], ['20–50%', 4, 1], ['50–100%', 2, 1]],
  },
}

/** The same sum a logistic regression does, so the sample predictions agree with the sample weights. */
export function predictSample(type, pattern) {
  const { intercept, weights } = MODELS[type]
  const parts = columnsOf(pattern).filter((c) => c.on && weights[c.key]).map((c) => weights[c.key])
  const sum = parts.reduce((total, [w]) => total + w, intercept)
  return { wrong: 1 / (1 + Math.exp(-sum)), parts: [...parts].sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])) }
}

export const DECISIONS = [
  {
    id: 'S-101', action: 'Temporary freeze', amount: 38500,
    said: 'Bhai order er taka ami nije pathaisi, but product ashe nai. 38,500 taka atkan please.',
    pattern: { bank: 'NEON', scam: 'FAKE_SELLER', band: '25K_50K', evidence: ['TRACE', 'ACCOUNT_CHECK'], involvement: 'unclear', sign: ['knownSender'] },
    review: { verdict: 'WRONG', reason: 'Should not have been frozen' },
  },
  {
    id: 'S-102', action: 'Freeze', amount: 64000,
    said: 'আমার সিম হঠাৎ বন্ধ হয়ে যায়, পরে দেখি ৬৪,০০০ টাকা নেই।',
    pattern: { bank: 'BCB', scam: 'SIM_SWAP', band: '50K_100K', evidence: ['TRACE', 'ACCOUNT_CHECK'], involvement: 'likely', sign: ['simChanged'] },
    review: { verdict: 'CORRECT' },
  },
  {
    id: 'S-103', action: 'Release', amount: 14200,
    said: 'The frozen 14,200 taka paid for a delivery from my shop. I am attaching the statement.',
    pattern: { bank: 'SKY', scam: 'OTHER', band: '10K_25K', evidence: ['STATEMENT'], involvement: 'unlikely', sign: ['steadyShop', 'knownSender'] },
    review: { verdict: 'CORRECT' },
  },
  {
    id: 'S-104', action: 'Temporary freeze', amount: 8700,
    said: 'Ekta britti er kotha bole OTP niye 8,700 taka niye gese.',
    pattern: { bank: 'DOEL', scam: 'FAKE_OFFER', band: 'UNDER_10K', evidence: ['TRACE'], involvement: 'unclear', sign: ['newAccount'] },
    review: null,
  },
]

const step = (id, actor, time, title, extra = {}) => ({ id, actor, cityAt: `2027-01-01T${time}:00+06:00`, title, data: {}, ...extra })

export const CASES = [
  {
    id: 'disagree',
    label: 'It disagrees with the judge',
    pattern: DECISIONS[0].pattern,
    decisionId: 'd',
    steps: [
      step('m', 'caller', '14:02', 'Report received', { detail: DECISIONS[0].said }),
      step('d', 'ai', '14:03', 'Temporary freeze of BDT 38,500 at NEON', {
        detail: 'The payment reached the account eight minutes before the report. The holder’s part is not clear yet, so the step is temporary.',
        confidence: 0.64,
        data: { factorsFor: ['The trace reaches this account'], factorsAgainst: ['The sender has paid this account before'] },
      }),
      step('g', 'system', '14:03', 'Safety check passed', { detail: 'Bank rule sheet and proof checked by code. Temporary freeze allowed.' }),
      step('a', 'action', '14:03', 'Freeze request sent to NEON', { result: 'Accepted by the bank' }),
    ],
  },
  {
    id: 'agree',
    label: 'It agrees with the judge',
    pattern: DECISIONS[1].pattern,
    decisionId: 'd',
    steps: [
      step('m', 'caller', '16:40', 'Report received', { detail: DECISIONS[1].said }),
      step('d', 'ai', '16:41', 'Freeze BDT 64,000 at BCB', {
        detail: 'The SIM changed 30 hours ago and the money left minutes later for an account that had never been paid from here.',
        confidence: 0.88,
        data: { factorsFor: ['SIM changed 30 hours ago', 'The trace reaches this account'], factorsAgainst: [] },
      }),
      step('g', 'system', '16:41', 'Safety check passed', { detail: 'Bank rule sheet and proof checked by code. Freeze allowed.' }),
      step('a', 'action', '16:41', 'Freeze request sent to BCB', { result: 'Accepted by the bank' }),
    ],
  },
]

// New reviews per week: [reviewed, shadow matched the officer, officer said "correct"]. The last column is what
// a model that always answers "the decision was right" would score. Totals: 312 reviewed, 241 correct.
export const WEEKS = [
  [18, 11, 14], [22, 14, 17], [27, 18, 21], [30, 22, 23], [33, 23, 25],
  [35, 27, 27], [36, 27, 28], [37, 30, 28], [37, 29, 29], [37, 30, 29],
].map(([n, shadow, right], i) => ({ week: i + 1, n, shadow: Math.round((shadow / n) * 100), baseline: Math.round((right / n) * 100) }))

export const COUNTS = { decisions: 412, reviewed: 312, wrong: 71 }
export const TARGETS = { reviewed: 738, wrong: 185, label: 'planning estimate, not a guarantee' }
export const BANKS = [['BCB', 88, 17], ['DOEL', 61, 14], ['NEON', 74, 22], ['OHB', 38, 7], ['SKY', 51, 11]]

/** [criterion, where the sample stands]. All are unmet; the thresholds after the first two are proposals. */
export const CRITERIA = [
  ['At least 738 reviewed decisions (planning estimate)', '312 reviewed'],
  ['At least 185 marked wrong (planning estimate)', '71 marked wrong'],
  ['Enough labels for every bank and decision type (proposed: 30 wrong in each)', 'No bank has 30 wrong, even with both types together'],
  ['Calibration within 10 points in every probability group (proposed)', 'Release decisions: only 14 held out, too few to tell'],
  ['Clearly better than always answering “right” on held-out decisions', 'Freeze: 1 decision better. Release: none'],
  ['No bank is treated worse than the others (error rates compared)', 'Cannot be measured yet'],
  ['Written sign-off from bank officers', 'Not asked yet'],
]
