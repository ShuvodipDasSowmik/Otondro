// The one interface between the two halves of the case pipeline (docs/plans/M-case-pipeline.md).
//   Part A (intake + investigation) builds a CaseFile from the DB and the city.
//   Part B (decision + action)      turns a CaseFile into a Plan and carries it out.
// Both sides validate with these schemas, so a missing field fails loudly in tests instead of silently in a run.
import { z } from 'zod';

export const ASK_VALUES = [
  'TRANSACTION_ID', 'AMOUNT_AND_TIME', 'RECIPIENT', 'PAYMENT_PROOF', 'ONE_TIME_CODE',
  'RECENT_ACTIVITY', 'POLICE_REPORT', 'HOW_IT_HAPPENED', 'SOURCE_OF_MONEY',
];
export const OUTCOMES = ['RECOVERED', 'PARTIAL', 'LOST', 'REJECTED', 'DUPLICATE', 'RELEASED', 'RELEASE_REFUSED'];
export const CASE_KINDS = ['THEFT', 'RELEASE_REQUEST', 'QUESTION', 'SPAM', 'UNKNOWN'];

const bank = z.enum(['BCB', 'DOEL', 'NEON', 'OHB', 'SKY']);

// ---------- What Part A's reader makes of one message (also used for messages that never become a case) ----------
export const Reading = z.object({
  messageId: z.string(),
  language: z.enum(['bn', 'banglish', 'en', 'mixed']),
  intent: z.enum(CASE_KINDS),
  claims: z.object({
    amount: z.number().int().nullable(),
    time: z.string().nullable(), // as the caller said it
    transferRefs: z.array(z.string()), // TX-...
    accounts: z.array(z.string()), // BC-/DW-/NB-/OH-/SK-...
    recipient: z.string().nullable(),
    howItHappened: z.string().nullable(), // short, English
    claimsToBe: z.string().nullable(), // "the account holder", "her son", ... when the caller speaks for someone else
  }),
  question: z.string().nullable(), // for QUESTION: what they want to know, short English
  injection: z.object({ flagged: z.boolean(), snippets: z.array(z.string()) }), // text trying to give the system orders
  summary: z.string(), // one English sentence for the timeline
});

// ---------- Everything Part B needs to decide, rebuilt from the DB on every event ----------
export const Evidence = z.object({
  id: z.string(), // the city's evidence id: TX-..., ST-..., a file id, an approval id, ...
  type: z.enum(['TRANSFER', 'CALLER_ANSWER', 'FILE', 'CODE', 'APPROVAL', 'ACCOUNT_CHECK', 'STATEMENT']),
  info: z.enum(ASK_VALUES).nullable(), // for caller answers
  summary: z.string(),
  fields: z.record(z.string(), z.any()).nullable(), // e.g. readPdf fields, transfer amount
  cityAt: z.string().nullable(),
});

export const Hop = z.object({
  ref: z.string(), from: z.string(), fromBank: bank, to: z.string(), toBank: bank,
  amount: z.number().int(), at: z.string(), memo: z.string().nullable(), dealtBefore: z.boolean().nullable(),
});

export const Holder = z.object({
  accountId: z.string(), bankId: bank,
  connected: z.boolean(), // false → limited view (LimitedAccount), but freezes still work
  balance: z.number().int().nullable(),
  owner: z.string().nullable(), customerId: z.string().nullable(),
  opened: z.string().nullable(), simChanged: z.string().nullable(),
  monthly: z.array(z.object({ month: z.string(), in: z.number(), out: z.number(), count: z.number() })),
  stolenIn: z.number().int(), // traced stolen amount that reached this account
  stillHere: z.number().int().nullable(), // min(stolenIn - moved on, balance): what a freeze could hold
  watched: z.boolean(),
  risk: z.record(z.string(), z.any()), // code features: accountAgeDays, simChangedRecently, newPayersThisWeek, fastOutflow, ...
});

export const CaseFile = z.object({
  caseId: z.string(), runPk: z.string(), runId: z.string(), cityCaseId: z.string().nullable(),
  cityNow: z.string().nullable(), status: z.enum(['open', 'closing', 'closed']),
  kind: z.enum(CASE_KINDS),
  callers: z.array(z.object({
    customerId: z.string().nullable(), name: z.string().nullable(), bankId: bank.nullable(),
    ownAccounts: z.array(z.string()), messageIds: z.array(z.string()), language: z.string().nullable(),
  })),
  readings: z.array(Reading),
  identity: z.object({
    verified: z.boolean(), // the caller owns the account they talk about
    notes: z.array(z.string()),
  }),
  victimAccount: z.string().nullable(),
  amountReported: z.number().int().nullable(),
  evidence: z.array(Evidence),
  trail: z.object({ hops: z.array(Hop), holders: z.array(Holder), complete: z.boolean() }),
  freezes: z.array(z.object({
    cityFreezeId: z.string().nullable(), accountId: z.string(), bankId: bank.nullable(), amount: z.number().int(),
    kind: z.enum(['TEMPORARY', 'PERMANENT']).nullable(), status: z.string(), basis: z.string().nullable(),
    expiresCityAt: z.string().nullable(),
  })),
  pendingActions: z.array(z.object({ type: z.string(), key: z.string(), status: z.string(), readyAt: z.string().nullable() })),
  asked: z.array(z.object({ info: z.enum(ASK_VALUES), status: z.enum(['WAITING', 'AVAILABLE', 'LATER', 'NONE']), evidenceId: z.string().nullable() })),
  linkedCaseIds: z.array(z.string()), // O1: other cases whose money reached the same account
  corrections: z.array(z.object({ caseId: z.string(), reason: z.string() })), // O3: officer corrections on similar cases
});

// ---------- What Part B decides ----------
export const PlannedAction = z.object({
  key: z.string(), // idempotency key within the case, e.g. 'freeze:NB-4471' — same key never sent twice
  action: z.record(z.string(), z.any()), // a city NewAction body: { type: 'REQUEST_FREEZE', account_id, amount, basis, evidence }
});

export const Plan = z.object({
  decision: z.object({
    action: z.string(), // FREEZE | CONFIRM | RELEASE | ASK | WATCH | WAIT | CLOSE | REFUSE | ESCALATE
    reason: z.string(),
    confidence: z.number().min(0).max(1),
    documentId: z.string().nullable(),
    evidenceIds: z.array(z.string()),
    factorsFor: z.array(z.string()),
    factorsAgainst: z.array(z.string()),
    unsureAbout: z.array(z.string()),
  }),
  actions: z.array(PlannedAction),
  close: z.object({
    outcome: z.enum(OUTCOMES), messageToCaller: z.string(), reportToBank: z.string(), evidence: z.array(z.string()),
  }).nullable(),
  waitFor: z.string().nullable(), // what would make us look again, for the timeline ("caller's POLICE_REPORT")
});
