// Shared: the one interface between the two halves of the case pipeline (docs/plans/M-case-pipeline.md, section 2).
//   Part A (intake + investigation) builds a CaseFile from the DB.
//   Part B (decision + action)      turns a CaseFile into a Plan and carries it out.
// Changed only after telling the other side, in one commit.
import { z } from 'zod';

export const Reading = z.object({
  language: z.enum(['bn', 'banglish', 'en', 'mixed']),
  intents: z.array(z.enum(['THEFT', 'RELEASE', 'QUESTION', 'SPAM', 'THANKS', 'OTHER'])).min(1),
  amounts: z.array(z.number().int()),
  transferRefs: z.array(z.string()),
  accounts: z.array(z.string()),
  victimName: z.string().nullable(),      // when they write for somebody else
  aboutSomeoneElse: z.boolean(),
  givesOrders: z.boolean(),               // only a note for the officer, never changes a decision
  summary: z.string(),
});

// O3: an officer correction of a similar case. `effect` is CAUTION, URGENCY or NOTE.
export const Correction = z.object({
  id: z.string(), reason: z.string(), kind: z.string(), matchedOn: z.array(z.string()),
  effect: z.string().optional(), documentId: z.string().nullish(), bankId: z.string().optional(), conflict: z.boolean().optional(),
});

export const CaseFile = z.object({
  caseId: z.string(), runPk: z.string(), runId: z.string(), cityCaseId: z.string().optional(),
  closed: z.boolean().optional(),         // a closed case can only have its freezes confirmed again after a rule change
  now: z.string(), runEndsAt: z.string().nullable(),
  kind: z.enum(['THEFT', 'RELEASE_REQUEST', 'UNKNOWN']),
  duplicateOf: z.string().nullish(),      // a closed case about the same theft
  traced: z.boolean().optional(),         // false: the tracing service did not answer yet, so no facts about money
  callers: z.array(z.object({
    messageId: z.string(), bankId: z.string(), customerId: z.string(), name: z.string(),
    accounts: z.array(z.string()), ownsAccount: z.boolean(), text: z.string(), reading: Reading,
  })),
  victim: z.object({ name: z.string().nullable(), accountId: z.string().nullable() }),
  stolenTransfers: z.array(z.object({ ref: z.string(), at: z.string(), amount: z.number(), from: z.string(), to: z.string() })),
  stolenTotal: z.number().int(),          // sum of stolenTransfers, never the caller's number
  holders: z.array(z.object({
    accountId: z.string(), bankId: z.string(), connected: z.boolean(),
    stolenArrived: z.number().int(), stillHere: z.number().int(),
    freezeLimit: z.number().int().optional(), // most we may still ask for: counts the balance and freezes of every case
    traceRefs: z.array(z.string()),       // transfers that brought the money: the TX- evidence
    checked: z.boolean(),                 // looked up in this run: the account id counts as evidence
    risk: z.record(z.string(), z.unknown()),  // accountAgeDays, simChangedHoursAgo, newPayers, movedOutWithinMinutes, dealtBefore, memos,
                                              // shop, and what the records suggest: involvement, factorsFor, factorsAgainst
  })),
  cashedOut: z.number().int(),
  releaseTarget: z.object({
    freezeId: z.string(), accountId: z.string(), amount: z.number(), traceRef: z.string().nullable(),
    facts: z.record(z.string(), z.unknown()),
  }).nullable(),
  evidence: z.array(z.object({
    id: z.string(), kind: z.enum(['TRACE', 'ACCOUNT_CHECK', 'STATEMENT', 'POLICE_REPORT', 'APPROVAL', 'FILE']),
    accountId: z.string().nullable(), info: z.string().nullable(), text: z.string().nullable(),
  })),
  asked: z.array(z.object({ info: z.string(), messageId: z.string().nullable(), status: z.enum(['WAITING', 'AVAILABLE', 'LATER', 'NONE']), since: z.string() })),
  actions: z.array(z.object({ key: z.string(), type: z.string(), request: z.record(z.string(), z.unknown()), status: z.string(), reason: z.string().nullable() })),
  freezes: z.array(z.object({ freezeId: z.string().nullable(), accountId: z.string(), amount: z.number(), kind: z.string().nullable(), status: z.string(), basis: z.string().nullable(), expiresAt: z.string().nullable() })),
  linkedCases: z.array(z.object({         // O1: cases that lead to the same account
    caseId: z.string(), accountId: z.string(), kind: z.string().nullish(), outcome: z.string().nullish(),
  })),
  corrections: z.array(Correction),      // O3
  deadlines: z.array(z.object({ kind: z.enum(['ANSWER', 'FREEZE_ENDS', 'RUN_ENDS']), at: z.string(), passed: z.boolean() })),
  unsureAbout: z.array(z.string()).optional(), // doubts about the facts themselves
  costUsd: z.number(),
});

export const Plan = z.object({
  decision: z.object({
    action: z.enum(['FREEZE', 'CONFIRM', 'RELEASE', 'KEEP_FREEZE', 'ESCALATE', 'ASK', 'WAIT', 'CLOSE']),
    reason: z.string(), confidence: z.number().min(0).max(1),
    documentId: z.string().nullable(), evidenceIds: z.array(z.string()),
    factorsFor: z.array(z.string()), factorsAgainst: z.array(z.string()), unsureAbout: z.array(z.string()),
  }),
  actions: z.array(z.object({ key: z.string(), action: z.record(z.string(), z.unknown()) })),  // action = the city's body
  close: z.object({ outcome: z.string(), messageToCaller: z.string(), reportToBank: z.string(), evidence: z.array(z.string()) }).nullable(),
  corrections: z.array(Correction).optional(), // O3: applied to this decision; executePlan writes them down
  urgent: z.boolean().optional(),
});

// How many thefts of other cases reached this account. One that turned out to be none doesn't count.
export const otherTheftsAt = (file, accountId) => new Set(file.linkedCases
  .filter((l) => l.accountId === accountId && l.kind === 'THEFT' && !['REJECTED', 'DUPLICATE'].includes(l.outcome))
  .map((l) => l.caseId)).size;

// Ask for a temporary freeze again this long before it should end. Early, because a request takes 6 minutes and we have
// seen a bank end a freeze after 20 minutes that its own document gives 30.
export const RENEW_BEFORE_MINUTES = 20;

// City minutes after a question until we go on without the answer. 'Later' answers get more time.
export const ANSWER_WAIT = 6;
export const LATER_WAIT = 15;

// Action keys: the same key never acts twice within a run (actions.idempotency_key).
export const keys = {
  watch: (account, n) => `watch:${account}:${n}`,
  ask: (info, messageId) => `ask:${info}:${messageId}`,
  freeze: (account, n) => `freeze:${account}:${n}`,
  escalate: (account, n) => `escalate:${account}:${n}`,
  confirm: (freezeId, documentId) => `confirm:${freezeId}:${documentId}`,
  release: (freezeId) => `release:${freezeId}`,
};
