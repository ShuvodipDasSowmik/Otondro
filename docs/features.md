# Features: Golden Hour

What we need to build, so the team can divide it. Requirement IDs (R1, O1...) are explained in `PROBLEM.md`.
Detailed plans come later, in `MODULES.md` and `plans/`.

**Status:** draft. Assumes **Idea A** (staged AI pipeline with code guardrails), which the team has not confirmed yet.

## Base: build first, everything depends on it

| # | Feature | What it does | Requirements | Owner |
|---|---|---|---|---|
| F1 | Setup and deploy | App skeleton, database, Docker, first online deploy, environment variables | R7, R43, R44, R46 | |
| F2 | Event inbox | Checks the key, saves the event, replies `200`, skips duplicates, returns bank tokens, keeps runs apart, continues after a restart | R1, R2, R3, R5, R6, R19, R22 | |
| F3 | City API client | Makes all calls to the city with the key, timeouts and safe retries. After a call with no answer, checks the state first, so a freeze is never repeated blindly | R4, R20, R54 | |
| F4 | Case records | Saves every step, reason, document, evidence, doubt and LLM cost. Survives the end of a run and a restart | R24, R25, R26, R27 | |

## AI case handling

| # | Feature | What it does | Requirements | Needs | Owner |
|---|---|---|---|---|---|
| F5 | Bank rules | Turns the document library into rule cards once, before any run. Handles rule changes during a run, for that run only | R10, R13, R49, R50, R51, R55 | F1 | |
| F6 | Message reading | Reads Bangla, Banglish and English. Finds the message type and claims, checks who the caller is, ignores orders hidden in text | R9, R56, R57, R60, R61 | F2 | |
| F7 | Caller PDFs | Reads text and scanned files, and compares them with bank records | R10, R59, R60 | F3 | |
| F8 | Case linking | Opens a case, or adds the message to an existing one. Handles several people writing about one theft | R11, R21 | F3, F6 | |
| F9 | Money tracing | Looks up, follows and watches transfers across banks, including banks that are not connected | R12, R54 | F3 | |
| F10 | Asking callers | Asks for one of the nine fixed values, and handles late or missing answers | R12, R58 | F3, F6 | |
| F11 | Decision | Decides whether the money is stolen, how sure we are, and the evidence for and against | R17, R18, R25 | F5, F7, F9 | |
| F12 | Safety gate and actions | Code checks the document and proof, then freezes, confirms, releases, refuses or gets approval. Handles rejections, and freezes that need confirming again after a rule change | R14, R15, R23, R48, R52, R53 | F3, F5, F11 | |
| F13 | Replies and closing | Answers questions, using bank notices where they help. Closes cases with an outcome, a message to the caller and a report to the bank | R16, R36, R37 | F5, F6 | |

## Website

| # | Feature | Screens in `design/reference.html` | Requirements | Needs | Owner |
|---|---|---|---|---|---|
| F14 | Accounts and access | AdminLogin, AdminBanks, BankLogin, BankSignup, BankPending, BankSuspended | R28, R29, R32, R39, R41 | F1 | |
| F15 | Cases and freezes | BankCases, CaseDetail, BankFreezes | R33, R34, R39, R40, R42 | F4, F14 | |
| F16 | Notices and documents | BankNotices, BankDocuments | R35, R36, R37, R38 | F5, F14 | |
| F17 | Admin monitoring | AdminActivity, AdminRuns, AdminCosts | R30, R31, R42 | F4, F14 | |
| F18 | Settings | AdminSettings, BankSettings | None: **cut first** | F14 | |

## Testing

| # | Feature | What it does | Requirements | Owner |
|---|---|---|---|---|
| F19 | Test runs | Runs `test-1` to `test-8` and `D1` to `D12`, tests at 9 seconds per city minute, and restarts the backend in the middle of a run | R22, R47 | |

## Rules for every feature

- **R8:** the AI works by itself. No case ever waits for a human click.
- **R45:** clean code principles.

## Optional tasks (+2 marks each)

| # | Task | Build with |
|---|---|---|
| O4 | Private logs: no victim's phone number in our logs | F4 |
| O1 | Linked cases: connect victims whose money went to the same criminal account | F8 |
| O2 | Money map: draw where the stolen money went and what was frozen | F9, F15 |
| O3 | Officer corrections: a later, similar case uses an officer's correction (BankCorrections screen) | F11, F15 |

## Suggested split

- **Together first:** F1, and agree on the F4 record format, because both sides use it.
- **Person A, case engine:** F2, F3, F8, F9, F10, F11, F12
- **Person B, knowledge and website:** F4, F5, F6, F7, F13, F14, F15, F16, F17
- **Both:** F19
- **With a third person:** they take F5, F6, F7 and F19.

F11 and F12 matter most: fraud decisions carry 30 of the 100 first-round marks.

## Before planning

- [ ] Confirm Idea A
- [ ] Decide who owns what, and fill in the Owner columns
- [ ] Start the Test Runner and read its API docs. F2, F3, F10 and F12 can't be planned without them
- [ ] Ask the organizers whether our prepared template breaks the rule against code written before the event
