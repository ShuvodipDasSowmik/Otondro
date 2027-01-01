# Golden Hour

AI service that helps Byte City's banks stop stolen money before it is cashed out (RUET CSE Fest 2K27, Mission 02).
Problem summary: `PROBLEM.md`. Endpoints: `docs/api-contract.md`. Plans: `docs/plans/`.

## PDF reading: cheapest method first

Every PDF (the 21 library PDFs once, and callers' receipts and police reports during runs) goes through
`server/src/services/pdfText.js`:

```
1. Cache (pdf_cache, by SHA-256)        same file seen before       → $0, instant
2. PDF text layer (unpdf)               PDF contains real text      → $0, ~50 ms
3. Local OCR (Tesseract eng+ben)        scans and photos            → $0, ~3–6 s per page
4. Gemini Light                         only if OCR confidence < 0.8 or the text is unusable
```

Each result records `via` (`pdf_text_layer` | `tesseract` | `llm`) and `confidence`, and is cached.
Settings: `OCR_SCALE` (render scale, default 2 = 144 dpi), `OCR_MIN_CONFIDENCE` (default 0.8), `OCR_LOCAL=off` to skip step 3.

### Benchmark (1 Jan 2027)

Run: `node server/scripts/bench-ocr.js <folder of library PDFs> --scale 2` (no Gemini calls). Measured on a Windows
dev laptop with Node 24; expect Render's free-tier CPU to be 2–3× slower per page.

**How accuracy was measured**
- *Text PDFs rendered as images*: 4 library PDFs with a real text layer were rendered to images and OCR'd; their own text layer is the truth.
- *Real scan*: `BC-C08`, the one scanned library PDF; reference = Gemini's transcription.
- *Bangla*: Bangla paragraphs from 3 city notices drawn as an image in a Unicode Bangla font (clean image, so this is a best case, not a phone photo).
- *Similarity* = 1 − character edit distance (whitespace and markdown ignored). *Fields* = share of the truth's account ids, amounts, transfer ids and dates that OCR also found.

**Accuracy and speed (scale 2)**

| Document | Kind | Pages | ms / page | Tesseract confidence | Similarity | Key fields found |
|---|---|---|---|---|---|---|
| BC-M03 | text PDF as image | 1 | 3,566 | 0.90 | 0.831 | 3 / 3 |
| BC-M04 | text PDF as image | 1 | 6,589 | 0.92 | 0.910 | 7 / 7 |
| BC-M02 | text PDF as image | 2 | 5,397 | 0.915 | 0.914 | 11 / 11 |
| OH-M03 | text PDF as image | 5 | 3,858 | 0.892 | 0.945 | 6 / 6 |
| BC-C08 | real scan (vs Gemini) | 1 | 3,039 | 0.86 | 0.889 | 3 / 3 |
| CN-01 | Bangla as image | 1 | 604 | 0.92 | 0.997 | n/a |
| CN-03 | Bangla as image | 1 | 1,669 | 0.92 | 0.983 | n/a |
| CN-05 | Bangla as image | 1 | 1,185 | 0.93 | 0.991 | n/a |

- **Key fields: 30 / 30 found.** The gap in similarity is mostly decorative headers, rules and logos read as noise (e.g. `EE ee`), not the content the decision uses.
- **Bangla** reads well on clean images (one typical slip: `অ্যা` read as `আ্যা`). Phone photos will be worse; the confidence gate sends those to Gemini.
- Gemini Light on the same scan: 2,606 ms, $0.000233. **Local OCR is not faster than Gemini**; it is free, and it keeps working when the Gemini quota runs out.

**Memory (peak RSS of the Node process)**

| Render scale | DPI | Server before OCR | Peak during OCR | Added |
|---|---|---|---|---|
| 2 (default) | 144 | 68 MB | 308 MB | **+240 MB** |
| 3 | 216 | 69 MB | 354 MB | +285 MB |

Scale 3 gave no better accuracy (similarity within ±0.015, the same fields), so scale 2 is the default. Limits that keep
memory bounded: **one** Tesseract worker, pages read one at a time, at most 12 pages per file, and the worker is closed
after 5 idle minutes (memory returns to the baseline). Render free tier ≈ 512 MB in total: this fits next to the
server (~110 MB with PDF text reading) as long as mlserver does not load a large model. On a smaller instance, set `OCR_LOCAL=off`.

### Estimated cost saving

Measured: Gemini Light costs **$0.000233 per scanned page** (1 page, estimated price $0.10 / $0.40 per 1M tokens in / out;
`llm_calls` keeps the real token counts). Assumptions: **5 scanned caller files per run, 1.5 pages each**, and local OCR
passes the confidence gate for **85%** of pages (it passed 5 / 5 here; phone photos will fail more often).

| | Gemini for every scan | Tesseract first, Gemini for the rest | Saved |
|---|---|---|---|
| Per run (7.5 pages) | $0.0017 | $0.0003 | $0.0015 (85%) |
| 1,000 runs | $1.75 | $0.26 | **$1.49** |
| SaaS scale: 100,000 scanned pages / month | $23.30 | $3.50 | **$19.80 / month** |

Pages with a real text layer (20 of the 21 library PDFs) already cost $0 and are not in these numbers. The bigger
per-run cost is the case pipeline (reading messages and fraud decisions), not OCR. The trade-off is ~3–6 s per page
and up to +240 MB memory while a scan is being read.
