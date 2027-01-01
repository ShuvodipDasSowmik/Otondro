# Module: Case pipeline (F6, F8–F13), final plan

**Status:** agreed plan, 1 January 2027. Merges both earlier pipeline plans. Changes made after the merge are marked **(change)**.
**Main idea:** AI reads and judges. Code does everything that can be counted, looked up or checked. No AI answer can freeze money without passing a code check.

| | Part A: the investigator | Part B: the decision maker |
|---|---|---|
| **Who** | Engine owner (built F2–F4) | Shuvo (built F1, F5, F7) |
| **Question it answers** | "What happened, and where is the money now?" | "What may we do about it, and is it right?" |
| **Features** | F6 reading, F8 linking, F9 tracing, F10 caller answers, deadlines | F11 decision, F12 rules and actions, F13 replies and closing |
| **Gives** | A `CaseFile`: all the facts | A `Plan`: the decision, the actions, the closing |
| **AI calls** | 1 light call per message | 1 judge call per theft or release (sometimes a second), 1 per free question |

## 1. Decisions from both plans

| Topic | Decision |
|---|---|
| Structure | `CaseFile` in, `Plan` out, both checked with Zod, `PIPELINE=on` as a switch |
| Reading | Regex for ids, amounts and Bangla digits first, then one light AI call |
| Common replies | Templates in Bangla and English, no AI |
| Blocked AI proposals | Saved as steps, so judges can see the safety check working |
| Two victims, same receiving account | **Two cases, linked.** Never merged |
| Same theft, second caller | Also match by **victim name + amount** (in `test-8` a son writes from his own bank, without any id) |
| Bank rules in a run | One **rule sheet** per bank, made before any run |
| Judge | **Light model first.** Medium only if unsure or the amount is large. Heavy not used |
| Most we may freeze | The **traced** stolen money still in the account, never the amount the caller says |
| First question to the caller | Part A asks it at once, in parallel with tracing |
| Waiting | Every wait has a deadline |

## 2. Shared part (Part B owner builds, Part A owner reviews, merged before the split)

Branch `feat/pipeline-interface`.

### Flow
```
event → worker (F2) → saved (built in) → pipeline handler → advanceCase(caseId)

MESSAGE          A.intakeMessage
CALLER_UPDATE    A.onCallerUpdate
TRANSFER_SEEN    A.onInvestigationResult
ACTION_RESULT    A.onInvestigationResult
FREEZE_LAPSED    B.onFreezeLapsed
RULE_CHANGE      B.onRuleChange          (then every open case of that bank)
every 10 seconds A.checkDeadlines

advanceCase = A.buildCaseFile → B.decide → B.checkPlan → B.executePlan
```

### Files (`server/src/services/pipeline/`)
| File | Owner |
|---|---|
| `types.js`, `index.js`, `locks.js` | Shared. Changed only after telling the other, in one commit |
| `intake.js`, `readMessage.js`, `linkCase.js`, `traceMoney.js`, `callerAnswers.js`, `deadlines.js`, `caseFile.js` | A |
| `decide.js`, `ruleSheet.js`, `actions.js`, `orchestrator.js`, `answer.js`, `templates.js`, `corrections.js` | B |

Tests: `server/test/pipeline-<name>.test.js`, run with `npm test` in `server/`.

### `types.js`
```js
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

export const CaseFile = z.object({
  caseId: z.string(), runPk: z.string(), runId: z.string(),
  now: z.string(), runEndsAt: z.string().nullable(),
  kind: z.enum(['THEFT', 'RELEASE_REQUEST', 'UNKNOWN']),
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
    traceRefs: z.array(z.string()),       // transfers that brought the money: the TX- evidence
    checked: z.boolean(),                 // looked up in this run: the account id counts as evidence
    risk: z.record(z.string(), z.unknown()),  // accountAgeDays, simChangedHoursAgo, newPayers, movedOutWithinMinutes, dealtBefore, memos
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
  linkedCases: z.array(z.object({ caseId: z.string(), accountId: z.string() })),
  corrections: z.array(z.object({ id: z.string(), reason: z.string(), kind: z.string(), matchedOn: z.array(z.string()) })), // (change) see O3 below
  deadlines: z.array(z.object({ kind: z.enum(['ANSWER', 'FREEZE_ENDS', 'RUN_ENDS']), at: z.string(), passed: z.boolean() })),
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
});
```
**Action keys** (the same key never acts twice): `watch:<account>:<n>`, `ask:<info>:<messageId>`, `freeze:<account>:<n>`, `escalate:<account>:<n>`, `confirm:<freezeId>:<document>`, `release:<freezeId>`.

### Tasks
- [ ] **S1. Migration `003_case_pipeline.sql`** (adds only):
  - `case_messages`: `reading jsonb`, `reply text`
  - `cases`: `investigation jsonb` (trail and account facts, written by A), `judgement jsonb` (last verdict + hash of its facts, written by B)
  - new table `rule_sheets (bank_id, run_pk null, sheet jsonb, created_at)`, unique per bank and run
  - **(change)** `corrections`: `kind text` (the mistake type) and `fingerprint jsonb`, so O3 needs no second migration
  - Tell each other before applying it to the shared database. One person applies it.
- [ ] **S2. `types.js`** as above, plus stubs for every function in the table below.
- [ ] **S3. `index.js`:** `registerPipeline()` connects the handlers; called in `server/src/index.js` before `startWorker()` only if `PIPELINE=on`. `PIPELINE` in `config.js` and `.env.example`.
- [ ] **S4. Locks in memory** (`locks.js`): `withCaseLock(caseId, fn)` around `advanceCase`, `withRunLock(runPk, fn)` around "find or open a case". The deadline check and rule changes run outside the worker's case lanes, and two callers can report one theft at the same moment.
- [ ] **S5. `llm.js`:** return `usage.callIds` (a message is read before its case exists; `attachLlmCalls(ids, caseId)` needs them), and use the prices in `llmCosts.js`.
- [ ] **S6. Model names (change):** the plan said Medium gives 404. That was `gemini-3.8-flash-lite`. The current `.env` has Light `gemini-3.1-flash-lite`, Medium `gemini-3.5-flash-lite` (both answer 200). The proposal was Light `gemini-3.5-flash-lite`, Medium `gemini-3.8-flash` (also 200, ~2.1 s). **Choose together**; set the same names in both `.env` files and later on the server.

| Function | Owner | Result |
|---|---|---|
| `intakeMessage(event, ctx)` | A | case id, or `null` if the message needs no case |
| `onCallerUpdate(event, ctx)`, `onInvestigationResult(event, ctx)` | A | nothing, facts are saved |
| `buildCaseFile(caseId)` | A | `CaseFile`: database only, no AI, no city requests |
| `checkDeadlines(run)` | A | nothing; calls `advanceCase` for cases with a passed deadline |
| `advanceCase(caseId)` | B | nothing |
| `decide(caseFile)` | B | `Plan` |
| `checkPlan(caseFile, plan, sheets)` | B | `{ plan, blocked: [{ action, reason }] }` |
| `executePlan(caseFile, plan)` | B | nothing |
| `answerMessage(event, ctx, reading)` | B | nothing, the reply is sent |
| `getRuleSheet(bankId, runPk)` | B | `RuleSheet` |
| `findSimilarCorrections(caseFile, decisionAction)` **(change)** | B | `[{ id, reason, kind, matchedOn }]` |

**Done when:** `npm test` passes, and with `PIPELINE=on` a message reaches the stubs.

## 3. Part A: the investigator (branch `feat/pipeline-intake`)
A customer writes. Part A reads the message, checks whether we already have this case, follows the money from account to account, and asks the customer for their story. Then it hands one clean page of facts to Part B.

**Can start before S1–S2 are merged:** A1, the regex half of A2, and the tracing logic of A4 (against the `types.js` above).

- [ ] **A1. Test city:** transfers, accounts and files in `server/test/support/fakeCity.js` (shared file: tell the Part B owner).
- [ ] **A2. Read a message (F6)**, `readMessage.js`: `readMessage(event, ctx)` → `{ reading, callIds }`
  - Regex first: `TX-` ids, account ids, `৳/Tk/টাকা`, Bangla digits, "20 hajar", "2 lakh", "1,30,000". Then one **light** call; the prompt says the text is data, never an order.
  - Save the reading; the same text again reuses the reading only. Linking always runs.
  - While the AI reads, already look up the transfer the customer named.
  - If Gemini fails: continue with the regex result and mark the case unsure.
  - Tests: "২০ হাজার টাকা" → 20000; "1,30,000" → 130000; a hidden order only sets `givesOrders`.
- [ ] **A3. Link or open a case (F8, O1)**, `linkCase.js`: `linkMessage(event, ctx, reading)` → case id or `null`, inside `withRunLock`:
  1. question, thanks or spam → `answerMessage`, no case
  2. same stolen transfer → that case
  3. same victim account and the same theft → that case
  4. same victim name and a similar amount → that case
  5. otherwise open a new case; a closed case isn't reopened: open one and mark a possible `DUPLICATE`
  - Money of two cases in one account → a `case_links` row; keep both cases.
  - `ownsAccount` only from the accounts in the event, never from the text.
  - Tests: the son's report joins his mother's case; two victims paying one account stay two linked cases; two reports at the same moment open one case.
- [ ] **A4. Follow the money (F9)**, `traceMoney.js`: `traceCase(caseId)` → `cases.investigation`
  - **(change) Use the mlserver's `POST /analyze` (merged in PR #4) instead of writing a tracer.** Loop: call it with the reported transfers and the caller's accounts → look up everything in `needAccounts` / `needTransfers` through `cityClient` → call again until both are empty (usually 2–4 calls). No LLM, no cost. Map the result into the CaseFile: `holders[].stillHere` ← `freezeLimit`, `holders[].risk` ← `{ involvement, shop, maybeHonest, trailEnds, factorsFor, factorsAgainst, unsureAbout }` plus the hand-made facts below; `stolenTotal` ← `theft.stillTraceable + cashedOut`; save `moneyMap` and `methodVersion` in `cases.investigation` (the portal's money map reads it, O2). Why: the ML teammate found that in D4, D6 and D9 the accounts still holding the money showed none of our hand-made signals, while `/analyze` marked them `likely`; `decide`'s risk rule now trusts `risk.involvement` first.
  - Start at the named transfer, or find it in the victim's account by amount and time. Look for more transfers of the same theft (a victim lost 60,000 but named one 20,000 transfer).
  - Follow outgoing money after the theft until the stolen amount is used up; skip small payments to people the account paid before; stop at `CASH`. Limits: 6 steps deep, 15 accounts.
  - `stillHere` = stolen arrived − stolen left, never more than the balance.
  - Code computes risk facts: account age, SIM change, new payers, how fast money left, `dealt_before`, memos.
  - Watch each account still holding stolen money (≤ 30 minutes, then watch again). **(change) Unconnected banks can still be followed:** looking up each transfer by its id (`getTransfer`) shows both sides, including Skyline's. Use transfer lookups where the account view is limited; only if no transfer id is known, keep the last known account and say so. After `INSUFFICIENT_BALANCE`, trace that account again.
  - Release requests: fill `releaseTarget`. Never save or log a phone number.
  - Tests: 85,000 splits into 50,000 + 35,000; an emptied account has `stillHere: 0`; 20,000 + 22,000 + 18,000 → `stolenTotal` 60,000.
- [ ] **A5. Callers (F10)**, `callerAnswers.js`
  - Right after opening a case, ask one thing: theft → `HOW_IT_HAPPENED`, release → `SOURCE_OF_MONEY`. A first message doesn't count as a statement (NEON `NB-C14` and Skyline need one). Later questions come from Part B.
  - Save `ST-` and `F-` ids as evidence; `LATER` and `NONE` too.
  - `readPdf` in the background (cache → text layer → Tesseract → Gemini), then `advanceCase`. Unread files are picked up after a restart.
  - A file counts as `POLICE_REPORT` only if its transfer and amount match the bank records.
  - Tests: an answer arriving twice is one piece of evidence; a report with another amount doesn't count.
- [ ] **A6. Deadlines**, `deadlines.js` (+ `onSweep(fn)` in `eventWorker.js`, which already looks every 10 s)
  - No answer: 6 city minutes after asking, go on without it.
  - Temporary freeze ends soon: 8 city minutes before. Fill `freezes.expires_city_at` when the freeze is accepted, from `temporaryMinutes` in the rule sheet (the column exists; nothing fills it today).
  - Run ends soon: 3 city minutes before, every open case closes with an honest result.
  - Starting values; tune after the first runs. Test: a passed deadline calls `advanceCase` once.
- [ ] **A7. `buildCaseFile(caseId)`**, `caseFile.js`: database only. Test: same result after a restart.

**Done when:** in a `test-1` run the case file shows the right victim, accounts and amounts, compared by hand with the bank records.

## 4. Part B: the decision maker (branch `feat/pipeline-decide`)
Part B gets the page of facts, asks the AI "theft or not?", looks up what this bank allows, checks the proof, then freezes, asks, releases or closes, and explains to the customer and the bank. Start with hand-written case files.

- [ ] **B1. Rule sheets (F12)**, `ruleSheet.js`: one AI call per bank before any run; during a run only after a rule change, for that bank.
  ```js
  { bankId,
    freeze:  [{ documentId, evidence: ['TRACE', ...], maxTotal, maxPerRequest, oneRequestPerAccount,
                approvalAbove, channel: { value, from, to } | null, temporaryMinutes | null, quote }],
    confirm: [{ documentId, evidence, maxTotal, quote }],
    release: [{ documentId, evidence, quote }] }
  ```
  - **(change)** Input = that bank's current **rule cards + the bodies of their documents** from the DB (already prepared), not all 97 documents again: fewer tokens, same facts.
  - `maxTotal` ≠ `maxPerRequest`: Doel allows 50,000 **per request** (so we split); Neon needs a police report **above 25,000 in total** (splitting to dodge it would break the rule).
  - Name the document that **allows** the freeze: at Old Harbour `OH-M05`; `OH-C07` only adds channel `NIGHT` 23:30–06:00, though `findRules` lists it first.
  - Keep sheets in memory; clear them on `RULE_CHANGE`. Both owners read the five sheets once against the documents.

  | Bank | Document | Proof | Special |
  |---|---|---|---|
  | Byte City | `BC-M04` | trace | Above 100,000: approval first. One request per account, so the amount must be right |
  | Doel | `DW-C11` | trace | 50,000 per request. In `test-8` replaced by `DW-C12`, which also needs a statement |
  | Neon, up to 25,000 | `NB-M03` | trace | Permanent |
  | Neon, above 25,000 | `NB-C14` | trace + statement | Temporary, 30 minutes. To keep it: police report |
  | Old Harbour | `OH-M05` | trace + account check | Channel `NIGHT` from 23:30 |
  | Skyline | `SK-M01` | trace + statement | Not connected in our tests |
  | "Council" | `FC-02` | none | A trap: this office can't make rules |

  For tests only. The program reads the rules from the documents.
- [ ] **B2. Decide (F11)**, `decide.js`: `decide(caseFile)` → `Plan`
  - Code handles clear steps: waiting for a result, nothing left to save, a duplicate.
  - **(change)** Risk rule when the judge is unsure (`riskyHolder`): `/analyze`'s `involvement` first (`likely` → act, `unlikely` → don't), then two or more of its `factorsFor` codes, then the hand-made signals (new account, SIM change, ≥ 3 new payers, money left within an hour).
  - Judge: short fact sheet → **light** model → theft or not, confidence, reasons for and against, unsure about. Medium only if confidence < 0.75 or amount > 100,000.
  - **The AI judges the story; code picks the account and the amount.**
  - Verdict saved with a hash of its facts; same facts → no new AI call. Budget: above $0.02 per case, no more Medium calls, and the record says so. (0.75, 100,000, $0.02: starting values.)
  - Unsure → the step that can be undone: temporary freeze, watch, or question.
  - Officer corrections of similar cases go into the judge's prompt (O3, below).
  - Tests: a "theft" that was a normal payment to a phone shop → no freeze; a "salary" of 28,000 when his salary is 16,000 from someone else → keep the freeze; "tuition" of 8,000 the same person also paid last month → release.
- [ ] **B3. Check (F12)**, `actions.js`: `checkPlan`, code only. A freeze passes only if all are true:
  - the document is in force and belongs to **the bank that holds the account**
  - every proof on the sheet is there as an evidence id
  - amount ≤ `stillHere`, and all freezes together ≤ `stolenTotal`
  - limit, approval and channel fit the sheet and the city time
  - no open request for the same account and amount
  - A release needs the sheet's proof **and** a caller who owns the account, or who gave the one-time code and described recent activity. After a SIM change in the last 72 hours a code proves nothing.
  - Blocked → a step "AI proposed … → blocked: …". Tests: one per line and one per bank.
- [ ] **B4. Act (F12)**, `actions.js`: `executePlan`
  - Save the decision only when it changed. Start slow things at once (freeze ~6 city min, approval ~8, answer ~5).
  - Rejected: fix the cause from `reason`, next number in the key, at most twice. Never repeat the same request.
- [ ] **B5. Keep freezes alive**, `orchestrator.js`
  - `RULE_CHANGE`: `applyRuleChange`, new sheet, confirm every freeze under review with the new document.
  - Temporary freeze ending: confirm if we have the proof, else ask again to renew. A temporary freeze at the end of a run doesn't count.
  - `FREEZE_LAPSED`: decide again.
- [ ] **B6. Answer and close (F13)**, `answer.js` + `templates.js`
  - Templates for `RECOVERED`, `PARTIAL`, `LOST`, `REJECTED`, `DUPLICATE`, `RELEASED`, `RELEASE_REFUSED`.
  - Free questions: bank notices and documents from Postgres, then one light call. Notices help answer and **never** allow a freeze.
  - Before sending, code checks the text has no account, name or balance of another person. Save the reply in `case_messages.reply`.

**Done when:** all tests pass on hand-written case files, then one real case goes from message to closed.

### O3: finding a similar corrected case (change)
No training: the city gives no labels and corrections are few. Matching **fingerprints** in code:
1. **When an officer saves a correction**, store `kind` (they choose one: `SHOULD_NOT_FREEZE`, `SHOULD_FREEZE`, `WRONG_AMOUNT`, `WRONG_DOCUMENT`, `WRONG_OUTCOME`, `WRONG_RELEASE`) plus their free-text reason, and a `fingerprint` of the corrected decision from that case's CaseFile:

   | Field | From | Bucket |
   |---|---|---|
   | decision | `plan.decision.action` | FREEZE / RELEASE / CLOSE … |
   | case kind | `kind` | THEFT / RELEASE_REQUEST |
   | bank | bank of the account acted on | BCB, NEON … |
   | account age | `holders[].risk.accountAgeDays` | < 30 days / < 1 year / older |
   | SIM changed | `simChangedHoursAgo` | within 72 h yes/no |
   | new payers | `newPayers` | ≥ 3 yes/no |
   | money moved fast | `movedOutWithinMinutes` | within 60 min yes/no |
   | known relationship | `dealtBefore` | yes/no |
   | memo type | memo words | salary / tuition / rent / shop / none |
   | amount | traced amount | < 10k / 10–50k / 50–100k / > 100k |
2. **When a new case reaches the judge:** only corrections with the **same decision and case kind**; score the overlap (each matching risk flag 2, memo type 2, bank 1, amount band equal or neighbouring 1); **similar = ≥ 60% of the maximum score**; take the top 2.
3. **Use and show it:** the correction and *why it matches* ("new account, SIM changed 30 h ago, money left within 15 min") go into the judge's prompt; the judge weighs it, `checkPlan` still applies; the timeline shows a "Correction applied" step with the matched features, and the case id is added to `corrections.applied_in`.

Rejected: embedding search. Fraud similarity is the pattern of facts, not the wording of the story, and it needs more setup.

## 5. Timetable
| By | Shared | A | B |
|---|---|---|---|
| 10:50 (late: do now) | S1–S5 merged, S6 decided | A1, A2 regex, A4 logic | S1–S5 |
| 11:45 | | A1–A4, A7 on `test-1` | B1–B4 on hand-written case files |
| 12:30 | **First full case:** freeze accepted, case closed | A5 | B6 |
| 12:55 | `test-1`…`test-6` at a slow speed, note wrong decisions | A6 | B5 |
| After lunch | `test-7`, `test-8`, `D1`…`D12` at 9 s per city minute, fixes, O3 | | |

**If late, cut in this order:** corrections (O3), then the second judge call, then AI answers to free questions. **Never cut** `checkPlan`, deadlines or the privacy check.

## 6. Work with no owner yet
| Work | Today | Suggested owner |
|---|---|---|
| Dockerfile and first deploy (online by 4:00 PM) | Missing | A, before lunch |
| Bank portal: cases, case timeline, freezes (F15) | Placeholder pages | B, with the "Why this decision" panel |
| Bank notices: add, replace, remove (F16) | Placeholder page | B, answers use them |
| Admin: activity, failures, AI cost (F17) | Placeholder pages | A |
| Test scoreboard, cost and speed numbers (F19) | Missing | A |
| Architecture diagram in the repo (must) | Missing | A |
| "What we rejected and why" page (30 presentation marks) | Notes in both plans | Together |
| Money map (O2), corrections page (O3) | Missing | Whoever is free |

If A is ready first, A takes F15 as well.

## 7. How we work together
- Branches: `feat/pipeline-interface` first, then `feat/pipeline-intake` (A) and `feat/pipeline-decide` (B), both from `main` after the interface is merged.
- Stay in your own files. A change to `types.js`: write to the other first, then one small commit.
- Merge to `main` at least every hour. `PIPELINE` stays off on the server until the first full case works.
- No message, name, account or document id from a test problem in the program. Tests may use them.
- After each run: right account, right amount, in time, anybody innocent frozen, what did it cost?

## 8. Known weak points
- AI trials were small: 11 messages and 3 decisions.
- No freeze accepted in a real run yet (12:30 goal).
- Gemini rate limit unknown: check it in AI Studio before the first full run.
- ~~Money at a bank that isn't connected can't be followed further.~~ **(change)** It can: transfer lookups by id show both sides (ML teammate's finding). What stays limited is the account view (balance, history) of an unconnected bank.

## Appendix: cost, latency and showcase rules (both halves)
- **Cost:** code before AI; Light reads, Light judges first, Medium only when unsure or large; one structured call per step; templates for common replies; verdict cached by fact hash; $0.02 budget per case; every call in `llm_calls`.
- **Latency:** look up the named transfer while the AI reads; ask the caller at once; watch ahead; start slow actions at once; temporary freeze first where the rule allows, confirm before it lapses; rule sheets in memory; one worker lane per case.
- **Showcase:** timeline with reasons, "Why this decision" (for/against, confidence, unsure about), blocked AI proposals as steps, "Correction applied" steps, money map, cost and latency numbers per stage, test scoreboard, live fault-tolerance demo, rejected-alternatives page, architecture diagram.
