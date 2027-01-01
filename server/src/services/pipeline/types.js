// The contract between the two halves of the case pipeline. Change it only together, in one commit.
//   Investigation (intake, tracing, caseFile) gives a CaseFile. Decision (decide, actions) answers with a Plan.
import { z } from 'zod';

const texts = z.array(z.string());
const facts = z.record(z.string(), z.unknown());
const taka = z.number().int();

export const Reading = z.object({
  language: z.enum(['bn', 'banglish', 'en', 'mixed']),
  intents: z.array(z.enum(['THEFT', 'RELEASE', 'QUESTION', 'SPAM', 'THANKS', 'OTHER'])).min(1),
  amounts: z.array(taka),
  transferRefs: texts,
  accounts: texts,
  victimName: z.string().nullable(), // when they write for somebody else
  aboutSomeoneElse: z.boolean(),
  givesOrders: z.boolean(), // only a note for the officer, never changes a decision
  summary: z.string(),
});

const Involvement = z.enum(['likely', 'unclear', 'unlikely']);

export const CaseFile = z.object({
  caseId: z.string(),
  runPk: z.string(),
  runId: z.string(),
  now: z.string(),
  runEndsAt: z.string().nullable(),
  kind: z.enum(['THEFT', 'RELEASE_REQUEST', 'UNKNOWN']),
  duplicateOf: z.string().nullable(), // a closed case about the same theft
  callers: z.array(z.object({
    messageId: z.string(),
    bankId: z.string(),
    customerId: z.string(),
    name: z.string(),
    accounts: texts,
    ownsAccount: z.boolean(), // the victim's (or frozen) account is theirs, by the login and never by the text
    text: z.string(),
    reading: Reading,
  })),
  victim: z.object({ name: z.string().nullable(), accountId: z.string().nullable() }),
  stolenTransfers: z.array(z.object({ ref: z.string(), at: z.string(), amount: taka, from: z.string(), to: z.string() })),
  stolenTotal: taka, // sum of stolenTransfers, never the caller's number
  holders: z.array(z.object({
    accountId: z.string(),
    bankId: z.string(),
    connected: z.boolean(),
    stolenArrived: taka,
    stillHere: taka,
    freezeLimit: taka, // the most we may still ask for: counts the balance and every freeze already asked for
    traceRefs: texts, // transfers that brought the money: the TX- evidence
    checked: z.boolean(), // looked up in this run: the account id counts as evidence
    involvement: Involvement,
    maybeHonest: z.boolean(),
    shop: z.enum(['yes', 'uncertain', 'no']),
    factorsFor: texts,
    factorsAgainst: texts,
    unsureAbout: texts,
    risk: facts, // accountAgeDays, simChangedHoursAgo, newPayers, movedOutWithinMinutes, dealtBefore, memos
  })),
  cashedOut: taka,
  releaseTarget: z.object({
    freezeId: z.string(),
    accountId: z.string(),
    amount: taka,
    traceRef: z.string().nullable(), // the payment that was frozen
    facts, // involvement, factorsFor, factorsAgainst, unsureAbout, memo
  }).nullable(),
  evidence: z.array(z.object({
    id: z.string(),
    kind: z.enum(['TRACE', 'ACCOUNT_CHECK', 'STATEMENT', 'POLICE_REPORT', 'APPROVAL', 'FILE']),
    accountId: z.string().nullable(),
    info: z.string().nullable(),
    text: z.string().nullable(),
  })),
  asked: z.array(z.object({
    info: z.string(),
    messageId: z.string().nullable(),
    status: z.enum(['WAITING', 'AVAILABLE', 'LATER', 'NONE']),
    since: z.string(),
  })),
  actions: z.array(z.object({
    key: z.string(),
    type: z.string(),
    request: facts,
    status: z.string(),
    reason: z.string().nullable(),
  })),
  freezes: z.array(z.object({
    freezeId: z.string().nullable(),
    accountId: z.string(),
    amount: taka,
    kind: z.string().nullable(),
    status: z.string(),
    basis: z.string().nullable(),
    expiresAt: z.string().nullable(),
  })),
  linkedCases: z.array(z.object({ caseId: z.string(), accountId: z.string() })),
  corrections: z.array(z.object({ id: z.string(), reason: z.string(), kind: z.string(), matchedOn: texts })),
  deadlines: z.array(z.object({
    kind: z.enum(['ANSWER', 'FREEZE_ENDS', 'RUN_ENDS']),
    at: z.string(),
    passed: z.boolean(),
  })),
  unsureAbout: texts, // doubts about the facts themselves
  costUsd: z.number(),
});

export const Plan = z.object({
  decision: z.object({
    action: z.enum(['FREEZE', 'CONFIRM', 'RELEASE', 'KEEP_FREEZE', 'ESCALATE', 'ASK', 'WAIT', 'CLOSE']),
    reason: z.string(),
    confidence: z.number().min(0).max(1),
    documentId: z.string().nullable(),
    evidenceIds: texts,
    factorsFor: texts,
    factorsAgainst: texts,
    unsureAbout: texts,
  }),
  // action = the city's body. Keys: watch:<account>:<n>, ask:<info>:<messageId>, freeze:<account>:<n>,
  // escalate:<account>:<n>, confirm:<freezeId>:<document>, release:<freezeId>. The same key never acts twice.
  actions: z.array(z.object({ key: z.string(), action: facts })),
  close: z.object({
    outcome: z.string(),
    messageToCaller: z.string(),
    reportToBank: z.string(),
    evidence: texts,
  }).nullable(),
});
