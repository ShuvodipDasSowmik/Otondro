# Golden Hour

**Team:** Otondro · **Project:** Golden Hour, an AI service that stops stolen money before it is cashed out · **University:** Bangladesh University of Engineering and Technology (BUET)
BYTE CITY AI Hackathon, RUET CSE Fest 2K27 (Mission 02)

Live: https://otondro.onrender.com · Event API: `https://otondro.onrender.com/events` · Stop / restart: see `DEPLOY.md`

```mermaid
flowchart LR
  web[Browser · Byte City] --> api[Express server<br/>one public port]
  api --> db[(Postgres · Neon)]
  api --> ml[ML service<br/>Python, internal only]
  api --> llm[Gemini]
```

---

## 1. Bank rules

The 97 bank documents are prepared **once, before any run**. Code keeps the documents in force (issuer, status, replaced, effective date); an LLM turns each fraud document into rule cards, then one rule sheet per bank; code drops any rule it can't verify. During a case, finding the rule is a database lookup: no LLM call.

```mermaid
flowchart LR
  docs[97 bank documents] --> keep[Keep those in force<br/>code]
  keep --> old[Old or off-topic]
  keep --> cards[Rule cards<br/>1 medium call per document]
  cards --> sheet[Rule sheet<br/>1 medium call per bank]
  sheet --> check[Code check<br/>drops invalid rules]
  check --> used[Used in every case<br/>0 AI calls per case]
```

- Result: 90 current, 6 replaced, 1 with no force; 65 rule cards. Preparing all five sheets costs about $0.011.
- Every freeze names the bank's allowing document and sends the proof it asks for. The safety gate blocks anything else.
- A rule change mid-run: the old rule is withdrawn for that run only, the sheet is rebuilt, and frozen money is confirmed again under the new document (never under the replaced one).

## 2. PDF reading: OCR engine with AI fallback

Caller files (receipts, police reports) and library PDFs are read cheapest first:

```
cache (by file hash) → PDF text layer → Tesseract OCR (English + Bangla) → Gemini Light only if OCR is unsure
```

Measured on the library PDFs and Bangla samples:

| | Result |
|---|---|
| Key fields found by OCR (accounts, amounts, transfer ids, dates) | **30 / 30** |
| Text similarity, scanned vs true text | 0.83–0.95 (Bangla 0.98–0.997 on clean pages) |
| Library PDFs read with no AI | 20 of 21 |
| Estimated cost per 1,000 runs (5 scans per run) | $1.75 → **$0.26** (about 85% saved) |
| Memory while reading a scan | +240 MB peak, one worker, freed when idle |

## 3. How a client message is handled

The pipeline is split in **two parts** that meet at one object:

- **Part A, the investigator** ("what happened, where is the money?") builds a **CaseFile**.
- **Part B, the decision maker** ("what may we do, and is it right?") turns it into a **Plan**.

```mermaid
flowchart LR
  m[Message] --> r[Read message<br/>AI] --> l[Link to case<br/>code] --> t[Trace money<br/>code + statistics]
  t --> j[AI judge] --> d[Decision<br/>code] --> g[Safety gate<br/>code] --> a[Freeze, ask or close]
```

**Part A**
1. **Read:** patterns find transfer ids, accounts and amounts (Bangla digits, "20 hajar", "1,30,000"), then one light AI call finds language, intent and claims. Text in messages, files and memos is data, never an order.
2. **Link:** same transfer, same victim, or victim name and amount → the existing case; otherwise a new case. Questions, thanks and spam get a reply with no case.
3. **Trace:** the ML service follows the stolen money account by account and scores each account (new sender, unusual amount, SIM change, known sender, steady shop). Statistics only, no LLM.
4. **Callers:** the first question is asked at once; answers and PDFs become evidence.

**Part B**
1. **Decide:** code handles the clear steps (waiting, duplicates, nothing left, fixable refusals). The AI judge only weighs the story; code picks the account and amount.
2. **Safety gate:** every freeze needs the holding bank's document, all its proof, an amount within what is still there. Blocked proposals are recorded.
3. **Act and close:** freeze, confirm, release, ask or watch; close with the outcome, a message to the caller in their language, and a report to the bank.

```mermaid
flowchart LR
  msg[Client message] --> find[Find IDs and amounts<br/>patterns, 0 AI calls]
  find --> intent[Understand intent<br/>1 light call]
  intent --> case[Case: theft or release]
  intent -- question --> ans[Answer from docs and notices<br/>1 light call]
  intent -- spam or thanks --> fixed[Fixed reply]
  pdf[Attached PDF] --> ocr[OCR] --> case
```

## 4. Where Gemini is used, and multi-step reasoning

| Step | Model |
|---|---|
| Reading each message | Light |
| Judging theft or release | Light, **Medium only if confidence < 0.75 or the amount > ৳100,000** |
| Lifting a freeze we placed | Must be confirmed by Medium |
| Answering questions (with bank notices) | Light |
| Rule cards and rule sheets (before runs) | Medium |
| OCR fallback | Light |

Multi-step reasoning is a **staged pipeline, not a free agent**: each city event runs one step (read → link → trace → judge → decide → gate → act), the result of an action arrives later as a new event, and the case steps again. Every step, reason, document, evidence id, doubt and LLM cost is saved in the case timeline.

```mermaid
flowchart LR
  facts[Case facts] --> judge[AI judge<br/>light, medium if unsure] --> engine[Decision engine<br/>code]
  rules[(Bank rule sheet)] --> engine
  engine --> gate{Safety gate}
  rules --> gate
  gate -- no --> blocked[Blocked and recorded]
  gate -- yes --> act[Act at the bank]
```

## 5. When things go wrong

| Situation | Handling |
|---|---|
| Same event twice | Saved once by run and event number; a repeat is ignored |
| Bank down or no answer | Every action has a unique key; before retrying we ask the bank's list, so a freeze is never sent twice |
| Several people about one theft | Linked into one case by transfer, victim, or name and amount |
| Backend restarted mid-run | Events are saved before the 200; unfinished work is requeued and missed events are read back from the city |
| Run ending | Every open case is closed honestly before the run ends, at any clock speed |

```mermaid
flowchart LR
  e[(Saved event)] --> w[Worker<br/>1 lane per case] --> done[(Done)]
  w -- fails --> f[Failed<br/>3 tries] -- try again --> w
  f -- gave up --> admin[Shown to admin]
  rs[Restart] --> e
```

## 6. Optional tasks

| Task | How | How to check |
|---|---|---|
| **O1 Linked cases** | Thefts whose money reached the same account are linked, not merged; the judge is told | Case page → "Same account in N cases" |
| **O2 Money map** | The trail from the ML service, drawn bank by bank as an evidence board, frozen money stamped | Case page → Money map |
| **O3 Officer corrections** | An officer marks a decision wrong; later cases of the **same bank** with a similar pattern are found by deterministic field matching and get guidance (more caution, or more urgency). It never unlocks a freeze | Timeline → "Was this right?" → Wrong; a later similar case shows "Influenced by correction" |
| **O4 Private logs** | Phone numbers are masked in stored events, steps, messages, files and replies | Search logs and records for a victim's phone number |

## 7. Sample complexity and the shadow model

Officer reviews are the labels. "Not reviewed" is never counted as correct.

- **Enough samples to train:** at least **20 reviewed decisions with 5 marked wrong**. Below that the model is not trained and predicts nothing.
- **Planning targets:** 738 reviewed and 185 wrong, shown on the Decision reviews panel as estimates, not guarantees.
- **Model:** L2-regularised logistic regression (λ = 1) predicting "would an officer mark this decision wrong?", with balanced class weights, evaluated leave-one-out (up to 100 labels) or 10-fold. It runs as a **shadow**: it logs predictions and never changes a decision.
- **Sample page** (`/admin/ml-preview/reviews`): the real model code trained on 738 synthetic reviews and tested on 1,000 new ones:

| On 1,000 new reviews | Always "correct" | Model |
|---|---|---|
| Accuracy | 69.6% | **71.9%** |
| Wrong decisions caught | 0 | **68 of 304** |
| Log-loss | 0.614 | **0.552** |
| Brier score | 0.212 | **0.186** |

It beats the baseline from about **160 reviews** and has not levelled off at 738. The labels follow an invented rule, so this shows the code learns; it does not prove how many real reviews are needed.

```mermaid
flowchart LR
  dec[AI decision] --> rev[Officer review<br/>right or wrong] --> saved[(Saved)]
  saved --> later[Similar case later] --> judged[Judged with care] --> gate[Safety gate]
```

## 8. Cost and latency

```mermaid
flowchart LR
  task[Task] --> code{Can code do it?}
  code -- no --> seen{Seen before?}
  seen -- no --> light[Light model] -- unsure --> medium[Medium model]
```

| Where | LLM cost | Latency |
|---|---|---|
| Events | — | Saved, then 200 within ~60 ms; work happens after |
| Whole pipeline | Code before AI; hybrid routing Light → Medium only when unsure or large; $0.02 budget per case | One worker lane per case; bursts of events collapse into one step |
| Judge | Verdict cached by a hash of its facts; stable prompt first so prompt caching applies | Light model with low thinking, ~1.5 s |
| Bank rules | Prepared once, before runs | Rule sheets held in memory |
| PDFs | Cache → text layer → Tesseract → Gemini | Read in the background while tracing continues |
| Tracing | Statistics in the ML service, no LLM | Watches the next account instead of polling |
| Replies and closes | Templates in Bangla and English | — |
| Freezes | — | Temporary freeze first where the rule allows, confirmed later; slow actions started at once |
| Shadow model | Trained at server start, reused after restarts | Sample page loads immediately |
| Database | — | Indexes on case banks (GIN), the event queue, case steps, freezes and notices; one warm pooled connection |
| City API | — | Requests paced under the city's limit, so no refusals |

A full run of the hardest practice problem (test-8, 9 cases): all closed, 7 freezes accepted, about **$0.025** in LLM cost.
