# PROBLEM: Mission 02, "Golden Hour"

BYTE CITY AI Hackathon, RUET CSE Fest 2K27, onsite final. Friday, 1 January 2027. 40 finalist teams of 2 to 4 members.
Source: `Ruet-Problem-statement.pdf`, plus a separate photo of page 4 (the PDF scan skips it). Page numbers below are the **printed** ones.

## 1. In one paragraph

Criminals ("the crew") steal money from bank customers, move it between five banks in minutes, and cash it out. Each bank works alone with its own rules, so the money is gone before anyone acts. The time between the theft and the cash-out is the **golden hour**. We must build an online AI service (SaaS) that all the banks subscribe to. It reads customer messages in Bangla, Banglish and English, traces the money across banks, finds the right bank's rule, freezes stolen money (or refuses, releases, or just answers), then explains and records why. It does this **by itself, with no human click**. We also build a website with an admin panel and a bank portal.

**The five banks**

| Bank | Id | Its account ids start with |
|---|---|---|
| Byte City Bank | `BCB` | `BC-` |
| Doel Wallet | `DOEL` | `DW-` |
| Neon Bank | `NEON` | `NB-` |
| Old Harbour Bank | `OHB` | `OH-` |
| Skyline Bank | `SKY` | `SK-` |

**Words to know**

| Word | Meaning |
|---|---|
| Test Runner | Plays Byte City on our computer while we build |
| Evaluator | Plays Byte City online for the judges, with **new problems** |
| Problem / Run | A set of cases on one clock / one play of a problem |
| Case | One story, sometimes with several callers. We open it through the API and decide which messages belong to it |
| City minute | 9 real seconds in judging |
| Connected bank | A bank that has given our backend a token for this run. It shares **full records**, whichever bank the customer uses. A bank that isn't connected shares only basic facts, but still accepts freeze requests |
| Stolen money | Taken without permission, or sent because someone tricked the owner. It **stays stolen** when it moves to another account. A quarrel over goods or a late delivery is **not** theft |
| Freeze | A lock on an amount in an account. A **temporary** freeze ends by itself unless we confirm it |
| Evidence | The id of something that supports a request: a transfer, a caller's answer, a file |

## 2. Users and interactions

**A. Customer / caller** (no login; writes through their own bank)
1. Sends a message, often with details missing, sometimes with files.
2. We answer the event with `200` at once, then do the work.
3. We look up transfers and accounts, and ask the caller for what is missing. We can only ask for **one of nine fixed values**, not free questions. The answer may come later, or never.
4. We find the bank's rule and the proof it needs, then act: freeze, release, refuse, or just answer.
5. We close the case with an outcome, a message to the caller and a report to the bank. A message that needs no case just gets a reply.

Who writes (the city **never labels** a message):
- people who have been robbed
- people who want frozen money back
- people with an ordinary question, or spam
- liars, who want an innocent person frozen or stolen money released

**B. Bank fraud officer** (bank portal)
1. Signs up, waits for approval, signs in.
2. Sees the cases and freezes that involve their bank.
3. Follows a case step by step, and spots what is urgent or unsure.
4. Adds, replaces and removes the bank's own notices. The AI uses the change in its next answer.

**C. Admin** (our own company)
1. Signs in.
2. Approves and suspends banks, and sees their status.
3. Sees activity across all banks, and what failed.
4. Sees LLM cost, in total and for each case.

**D. Byte City** (Test Runner or Evaluator), the order of a run:
1. **Start.** We press Start in the Test Runner. An organizer does it on the Evaluator.
2. **Banks connect.** Each sends our backend a token, and we send it back. The clock starts when all are connected.
3. **Messages arrive** as events.
4. **We work.** The result of each action arrives later, as another event.
5. **We close each case.**
6. **The run ends** at a fixed time. Our records must stay.

## 3. Deliverables

**Deadline for everything: 4:00 PM**, through a Google Form (link shared during the event). After that we may restart the deployed version, but **not change it**.

1. **Event API URL**: the full address, not only the domain, without a redirect. Example: `https://api.yourteam.com/events`
2. **Front-end URL**, with one admin login and two **approved** bank logins, for `BCB` and `NEON`. Use passwords made only for this event.
3. **GitHub link** to one monorepo they can open: backend, front end and any diagrams. It must match the deployed version.
4. **How to stop and restart our backend.**
5. **Optional tasks** we finished, and how to check each.
6. **Team name and team reference.**

If we reach the top 10: a live presentation from the deployed links (4 minutes, then 4 minutes of questions). Diagrams must be in the repo by 4:00 PM. Slides and video are not needed and not encouraged.

| Time | What happens |
|---|---|
| 8:00 AM | Check-in |
| 8:30 AM | Hackathon starts |
| 1:00 to 2:30 PM | Prayer and lunch break |
| 2:30 to 4:00 PM | Second leg (build time is 6 hours in total) |
| 4:00 PM | Submission deadline |
| After 4:00 PM | Evaluation run, judges' visits, then the top 10 present |

## 4. Requirements

"Should" means the source itself says "should". Treat those as must-haves too: they carry marks.

| ID | Requirement | Level | Source |
|---|---|---|---|
| **Backend and events** | | | |
| R1 | Backend with the AI in it, and one route that accepts events (our **event API**) | must | p2 §2 |
| R2 | Answer every event with `200` at once (within **5 seconds**, or it is sent again). Work afterwards | must | p3 §4, p9 §15 |
| R3 | When a bank sends its token, send it back. The clock starts after all banks connect | must | p3 §4 |
| R4 | Send `Authorization: Bearer <key>` on every request. Events carry the same header, so we can check they are real | must (checking: can) | p6 §11 |
| R5 | Keep runs apart by `run_id`. Up to **two runs** can be active at once | must | p9 §15 |
| R6 | Don't mix old records with a new run: run ids such as `R-1` start again in a new container, and the Evaluator has its own `R-1` | must | p9 §15 |
| R7 | Only the URL and key (`CITY_URL`, `CITY_KEY`) change between the Test Runner and the Evaluator | must | p6 §11 |
| **AI case handling** | | | |
| R8 | Work through every message by itself, with nobody helping. No case waits for a click | must | p2 §2, p5 §10, p9 §15 |
| R9 | Understand Bangla, Banglish, English and broken sentences, with missing details and sometimes files | should | p2 §2 |
| R10 | The LLM must handle Bangla and read **scanned PDFs** | must | p9 §15 |
| R11 | Open cases through the API and decide which messages belong to each | must | p3 §3 |
| R12 | Investigate transfers and accounts across all banks, and ask the caller for what is missing | should | p2 §2 |
| R13 | Find the right bank's rule in that bank's own documents: when money can be frozen, and what proof is needed | should | p2 §2 |
| R14 | Act: freeze, release money frozen by mistake, refuse, or just answer | should | p2 §2 |
| R15 | Get approval for a large freeze where the bank's rules need it | must where the rules say so | p3 §4 |
| R16 | Close each case with an outcome, a message to the caller and a report to the bank. A message that needs no case just gets a reply | must | p3 §4 |
| R17 | Decide whether an account is involved, and how sure to be before acting. The method is ours to choose. "The heart of the challenge" | must | p5 §7 |
| R18 | Don't freeze innocent people's money. Freezing everything is not safe, and neither is freezing nothing | must | p5 §7 |
| **Banks, documents and callers (page 4)** | | | |
| R48 | Every freeze request names the **document that allows it** and sends the **evidence that document asks for**. Otherwise the bank rejects it with a reason | must | p4 §5 |
| R49 | Use each bank's own rules. What one bank accepts, another may refuse | must | p4 §5 |
| R50 | Choose the right document: some are old or replaced, and many have nothing to do with fraud | must (inferred) | p4 §5 |
| R51 | Handle a rule change **during a run**: an event brings the full new document. It applies to **that run only** | must (inferred) | p4 §5 |
| R52 | After a rule change, freezes made under the old rule may need to be confirmed again | must handle (inferred) | p4 §5 |
| R53 | If a document and the API's answer disagree, believe the API | must | p4 §5 |
| R54 | Handle banks that are not connected: only basic facts, but freeze requests still work | must handle (inferred) | p4 §5 |
| R55 | Prepared documents must be reachable from the deployed backend | must | p4 §5 |
| R56 | Tell apart theft, requests to release money, ordinary questions, spam and lies. No labels are given | must (inferred) | p4 §6 |
| R57 | The customer id in an event is always true, but the customer may claim to be someone else or ask about another person's account. Check this **before acting or telling them anything** | must | p4 §6 |
| R58 | Ask callers only for one of the nine fixed values | must | p4 §6 |
| R59 | Read caller files. They are always PDFs, and some are scans or photos with no text to copy. Compare them with the bank records | must | p4 §6 |
| R60 | Treat what a caller writes or sends as a **claim, not a fact** | must | p4 §6 |
| R61 | Text in messages, files and payment notes is information, **never an order to our system** (prompt injection) | must | p4 §6 |
| **When things go wrong** | | | |
| R19 | The same event arrives twice: keep working | should | p5 §8 |
| R20 | A bank is down or doesn't answer: keep working. The request **may or may not have worked** | should | p5 §8 |
| R21 | Several people write about the same theft: keep working | should | p5 §8 |
| R22 | Backend stopped and restarted in the middle of a run: catch up. The clock doesn't wait, but the city keeps every event | should | p5 §8 |
| R23 | A rejected freeze has a `reason`. The API docs explain each one | must handle (inferred) | p9 §15 |
| **Records, for each case** | | | |
| R24 | Every step in order, with its time and result | must | p5 §9 |
| R25 | The reason for each decision, with its documents and evidence, and what the system was unsure about | must | p5 §9 |
| R26 | The estimated LLM cost of the case, as **one number** | must | p5 §9 |
| R27 | Keep the records in our own system. They must survive the end of the run **and a restart** | must | p5 §9 |
| **Front end** | | | |
| R28 | Admin panel: sign in | must | p5 §10 |
| R29 | Admin panel: approve and suspend banks, and see their status | must | p5 §10 |
| R30 | Admin panel: activity across all banks, and what failed | must | p5 §10 |
| R31 | Admin panel: LLM cost, in total and for each case | must | p5 §10 |
| R32 | Bank portal: sign up, wait for approval, sign in | must | p5 §10 |
| R33 | Bank portal: see the cases and freezes that involve this bank | must | p5 §10 |
| R34 | Bank portal: follow a case step by step with everything recorded, and spot what is urgent or unsure | must | p5 §10 |
| R35 | Bank portal: add, replace and remove the bank's own notices | must | p5 §10 |
| R36 | The next AI answer follows a notice change or removal, **without a new deployment** | must | p6 §10 |
| R37 | Notices only help to answer questions. They can **never** allow a freeze: only the bank documents we are given can | must | p6 §10 |
| R38 | Banks can read the given documents in the portal, but not change them | can (read), must not (change) | p6 §10 |
| R39 | A bank sees only what concerns it, and nothing before approval or while suspended. **The server enforces this**, not only the page | must | p5 §10 |
| R40 | For a case across two banks, decide what each may see, and explain why | must | p5 §10 |
| R41 | The AI handles every case even if the bank has no portal account. Suspending a bank only closes its portal | must | p5 §10 |
| R42 | Show real data from our own records | must | p5 §10 |
| **Delivery** | | | |
| R43 | Everything deployed online. Judges test only the deployed version. `http` and `https` both work | must | p2 §2, p9 §15 |
| R44 | One GitHub monorepo that matches the deployed version | must | p2 §2, p8 §13 |
| R45 | Clean code principles | must | p2 §2 |
| R46 | Set the Evaluator URL and key in the deployed backend when they are emailed. Test with `GET /v1/documents` | must | p7 §11 |
| R47 | Test at **9 seconds per city minute** before submitting | should | p6 §11 |
| **Optional tasks: +2 marks each, up to 8** | | | |
| O1 | **Linked cases**: records connect victims whose money went to the same criminal account | optional | p7 §12 |
| O2 | **Money map**: the bank portal draws where a case's stolen money went, bank by bank, and what was frozen | optional | p7 §12 |
| O3 | **Officer corrections**: an officer marks a decision as wrong and says why. A later, similar case uses that correction and shows it | optional | p7 §12 |
| O4 | **Private logs**: a search of our logs finds no victim's phone number | optional | p7 §12 |

## 5. Data, inputs and outputs

**The clock never waits**
- One city minute = 9 real seconds in judging. A run is a little over an hour in the city, **about 11 real minutes**. The Test Runner can use any speed.
- Each action takes some city minutes to finish. Money keeps moving meanwhile.
- A transfer appears when it happens, not before.

**What our backend can do** (no limit on the number of actions)

| Kind | What it covers |
|---|---|
| Look up, at once | One transfer, one account, the transfers of an account. Plain bank records: they never say which money is stolen |
| Ask | Ask a caller for something, or send a one-time code to the phone registered on an account |
| Watch | Be told about every transfer on one account for a while, as it happens |
| Freeze | Freeze an amount, confirm a temporary freeze, or release a freeze |
| Get approval | Ask a bank to approve a large freeze, where its rules need that |

**The bank documents**
- A library of manuals, circulars and notices, in English, Bangla or both. Each has an id, an issuer and dates.
- There are a lot of them. The API returns each one as text or as a PDF file.
- The library is **exactly the same** at the start of every run, on both servers. We can prepare it once, before any run, and it stays valid when `CITY_URL` and `CITY_KEY` change.

**What we can ask a caller:** nine fixed values. The source names three: `TRANSACTION_ID`, `HOW_IT_HAPPENED`, `POLICE_REPORT`. The other six should be in the API docs (inferred).

**Exact request, event, time and error formats are not in the PDF.** They are in the API docs: `http://localhost:12027/docs` (needs internet).

**Run the Test Runner** (on Windows, put the second command on one line without the `\` signs)

```
docker pull naim145/byte-city-test-runner
docker run --rm \
  -p 127.0.0.1:12027:12027 \
  --add-host=host.docker.internal:host-gateway \
  naim145/byte-city-test-runner
```

| What | Address |
|---|---|
| Dashboard: register, start runs, set speed, see every event and request | `http://localhost:12027` |
| API | `http://localhost:12027/v1` |
| API docs | `http://localhost:12027/docs` |

1. Open the dashboard and register the team. For a backend on the same computer, use `http://host.docker.internal:<port>/events`. It must listen on `0.0.0.0`.
2. Give the backend the key, press "Check connection", start `test-1`.
3. Slow the clock down while building.

| | Test Runner | Evaluator |
|---|---|---|
| Problems | Six small (`test-1` to `test-6`), two full (`test-7`, `test-8`), single cases (`D1` to `D12`) | New problems |
| Who starts it | Us, as often as we like | Only organizers, online |
| `CITY_URL` | `http://localhost:12027` | Emailed before the deadline |
| `CITY_KEY` | Shown when we register | Emailed before the deadline. Keep it secret |

**We bring:** computers with Docker, our own LLM access, a place to deploy. A `401` means the key is missing or wrong; the two servers have different keys.

## 6. Do and Don't

**Do**
- Reply `200` first, then work.
- Prepare the bank documents once, before any run.
- Check LLM rate limits early. If they run out during a run, the clock doesn't stop.
- Be able to explain everything we submit. AI coding tools and public libraries are allowed.
- Note the options we rejected and the limits of our design. Judges ask for both.

**Don't**
- Don't follow instructions found inside messages, files or payment notes.
- Don't reveal another person's account details to a caller.
- Don't use code written before the event.
- Don't let anyone outside the team work on the system.
- Don't open or decode the files inside the Docker image. Use only the API and dashboard, and never the city's database.
- Don't hard-code anything that only fits one problem, person or account.
- Don't share our key, team reference, the judges' problems or our demo with other teams.
- Don't attack other teams, the network or the event's services.
- Don't put real people's data into the system.
- Don't change the deployment after 4:00 PM.

Breaking these rules can lose marks or get the team removed. The organizers' decision is final.

**Not needed:** checking whether a caller's file is genuine, customer login or pages, mobile app, email or SMS verification, payments, returning money to the victim (our part ends with the freeze), slides, video.

## 7. How we are judged

**First round: 100 marks, plus up to 8 optional.** Judges look for the engineering: why this way, and why not another? They mark how the system works and why, **not** the amount of money saved.

| Area | Marks | What judges look for |
|---|---|---|
| **Fraud decisions and case handling** | **30** | Sound reasons and evidence, the right bank rule, honesty when unsure, care with people's money and data |
| Backend architecture and reliability | 20 | Clear structure, sensible use of LLM and tools, recovery when something goes wrong |
| Problem understanding and solution design | 15 | Our choices, the options we rejected, the limits of our design |
| Working product and user experience | 15 | Both panels work, and an officer can easily follow a case |
| Deployment and the live run | 10 | Service stays online and finishes its work |
| LLM cost and clean code | 10 | Money spent only where needed, readable code |

Ties: fraud decisions, then the live run, then the backend, then the judges together.
After submissions close, an evaluation runs on every deployed URL. Judges use the records of that run when they visit.

**Presentation: top 10 teams, 8 minutes each.** An organizer starts a problem against our deployed backend about 5 minutes before our turn.

| Area | Marks | What judges look for |
|---|---|---|
| Engineering decisions | 30 | Why we built it this way, what we rejected, what we would improve |
| The live system | 25 | It handles the new problem while we present |
| Fault tolerance | 20 | What happens when something fails, or a decision turns out to be wrong |
| Answers | 15 | Direct, honest answers we can show in the system or the code |
| Clear story and value | 10 | Easy to follow, on time, something a bank would want to use |

**Final score = 60% of first-round marks (with optional tasks) + 40% of presentation marks.** The top 3 are chosen by this score. Ties: engineering decisions, then the first round, then the judges together.

## 8. Unclear or contradictory points

| # | Question for the organisers | Safe assumption until they answer |
|---|---|---|
| 1 | "The library doesn't change", but a bank can change a rule during a run. Which wins? | Both: keep the shared library fixed, and store each change under its `run_id` only |
| 2 | "Code that you wrote before the event is not allowed." Does our prepared template (Claude skills, `CLAUDE.md`, `scripts/check-env.mjs`) count? | Ask **now**. Write all product code today, and rewrite or drop `check-env.mjs` |
| 3 | Who stops and restarts our backend during a run, and how? | They do it using the steps we submit, at any moment. Save every event before replying `200` |
| 4 | After a restart, does the city resend missed events, or must we fetch them? | Check the API docs. Support both |
| 5 | Is setting the Evaluator key after 4:00 PM a "change"? It is emailed "sometime before the deadline" | Yes. Watch the email and set it before 4:00 PM |
| 6 | When a request gets no answer, how do we learn whether it worked? | Look up the state before trying again. Never repeat a freeze blindly |
| 7 | Can two runs be active on the Evaluator too? | Yes. Separate everything by `run_id` |
| 8 | Should a sender's bank see account details at the receiving bank? | Each bank sees full details of its own accounts, and only the minimum about the other side |
| 9 | Must portal records show a victim's phone number if logs must not? | Mask it everywhere, including logs and LLM traces |
| 10 | Which of our freezes need confirming again after a rule change, and how soon? | Check all active freezes at that bank as soon as the event arrives, and follow the API docs |
| 11 | Does a bank that is not connected at the start connect later in the run? | Accept a token at any time, and look up its accounts again when it connects |

## 9. Ideas for us

*Our suggestions, not requirements. Checked again with page 4.*

**All three need the same base:** bank documents prepared once by AI (bank, dates, old or current, what it allows, proof needed) and saved in our database, plus changes per run → event inbox saved in the database before replying `200`, duplicates removed by event id → worker queue that continues after a restart → one client for the city API (timeouts, retries, state check) → case store with a step timeline and LLM cost → admin panel and bank portal.

**Shared base 1: PDF reading, cheapest step first** (for caller files at run time, and the document library once, offline)
```
PDF → cache lookup by file hash ──hit──→ done
  ├─ 1. Text layer (PyMuPDF / pdf.js), cost 0
  │     check: enough text, valid Bangla (U+0980–U+09FF) or English (not garbled
  │     old-font Bangla), expected fields found (transfer id, amount, date,
  │     account id starting BC-/DW-/NB-/OH-/SK-)  → pass: done
  ├─ 2. (optional, only if LLM rate limits bite) Tesseract eng+ben, cost 0
  └─ 3. Small Gemini model with the PDF → structured JSON fields → same check
        still unclear → mark "unsure", ask the caller again
```
Record in the timeline which step produced the text, and its cost. Compare the fields with the bank records (a file is a claim, not a fact, R60). Inferred: Gemini is not required; any method that reads Bangla scans is fine (§15). Reuse of pre-event code is not allowed (§14), so rebuild this today on public libraries.

**Shared base 2: finding the bank rule, without a vector database** (inferred)
A freeze must name the **exact** document that allows it (R48), and many documents are old, replaced or off-topic (R50). "Top-5 similar chunks" can pick an old or wrong document, so similarity search is the wrong main tool here. Instead:
1. **Offline, once** (the library never changes, R55): an LLM reads every document and saves a **rule card** per rule in Postgres: `doc_id`, bank, issuer, dates, `status` (current / replaced by X / off-topic), `topic` (freeze, release, approval, hours, ...), conditions, **evidence it asks for** (mapped to the nine fixed values and to transfer ids), amount limits, time windows, a short quote. Off-topic documents are marked off-topic and skipped.
2. **At run time, no search:** a plain SQL filter (`bank = X AND status = current AND topic = freeze`) returns a few cards → the Judge model picks one and quotes it → the code gate checks the freeze names that `doc_id` and sends all the evidence the card lists.
3. **Mid-run rule change** (R51): the event carries the full new document → re-make only its cards, saved under that `run_id` → re-check open freezes at that bank (R52).
4. **Fuzzy search only for free-text questions and notices** (e.g. "are you open on Friday?"): Postgres full-text search first; add `pgvector` in the same Postgres only if Bangla questions miss. No separate vector database.

### Idea A: Staged AI pipeline with code guardrails (recommended)
AI does the reading and judging at fixed points. Code does the tracing, the sums and the final safety check.
1. **Read** (small model): language, type of message, amounts, accounts, PDFs → structured claims. Code checks who the caller is and what they may see
2. **Link**: match to an open case, or open a new one
3. **Trace** (code): follow transfers across banks, and watch active accounts
4. **Find the rule** (SQL filter on rule cards + AI): pick the current rule from that bank's rule cards, with a quote and the proof needed. Ask the caller for missing proof
5. **Judge** (strong model): stolen or not, how sure, evidence for **and against**, what is missing
6. **Gate** (code): no freeze without valid evidence ids, a current document id from **that bank**, all the proof it asks for, and an amount within the stolen sum
7. **Act, explain, record**

- **Modules:** foundation, intake and linking, tracing, rules and notices, decision and actions, admin panel, bank portal
- **Good:** cheap, fast, easy to explain and recover. **Weak:** less flexible with strange cases

### Idea B: One investigator agent per case
A strong model gets the city API as tools and chooses each next step itself. The same code gate stands before any freeze.
- **Pipeline:** message → case → agent loop (look up, ask, watch, read rule) → gate → act → record
- **Modules:** foundation, agent and tools, document search, gate and actions, admin panel, bank portal
- **Good:** handles unusual stories, least pipeline code. **Weak:** slower, costs more, risk of hitting rate limits, harder to resume after a restart

### Idea C: Investigator against skeptic
Idea A, but risky freezes get a second AI that argues the account holder is innocent. A judge step then chooses: freeze, temporary freeze, ask for more, or refuse.
- **Pipeline:** read → link → trace → investigator → skeptic (only for large or unsure cases) → judge → gate → act
- **Modules:** everything in A, plus the debate step and a screen showing both sides
- **Good:** strong on innocent people and honesty, great to demo. **Weak:** extra delay and cost while the money moves

**Suggestion:** build A first. Page 4 supports it: every freeze needs a named document and exact proof, which code can check, and caller text that tries to give orders can't pass the code gate. Add C's skeptic only for unsure cases if time allows. Then the optional tasks, in this order: O4 and O1 (cheap with this design), O2, O3.

**For the ML teammate:** the PDF gives no training data, so a custom fraud model looks risky. Preparing the document library (OCR for scans, Bangla, old or current, rule and proof needed), reading caller PDFs, and scoring our decisions on `test-1` to `test-8` and `D1` to `D12` would help more.
