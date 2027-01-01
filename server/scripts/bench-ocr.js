// Measures local OCR (Tesseract) against known text: speed, memory and accuracy. No Gemini calls.
// Usage: node scripts/bench-ocr.js <folder with library PDFs> [--scale 2]
// Ground truth:
//   - text-layer PDFs: rendered to images and OCR'd; the PDF's own text layer is the truth
//   - BC-C08 (a real scan): Gemini's transcription, read from pdf_cache, is the reference
//   - Bangla: Bangla paragraphs from library text bodies, drawn as an image with a Bangla font
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import { extractText, getDocumentProxy } from 'unpdf';
import { pool, query } from '../src/db.js';
import { closeOcr, ocrImages, ocrPdf } from '../src/services/ocr.js';
import { extractFields } from '../src/services/pdfText.js';

const folder = process.argv[2];
const scale = Number(process.argv[process.argv.indexOf('--scale') + 1]) || 2;
if (!folder) throw new Error('usage: node scripts/bench-ocr.js <pdf folder> [--scale 2]');

const mb = () => Math.round(process.memoryUsage().rss / 1048576);
let peak = mb();
const sampler = setInterval(() => (peak = Math.max(peak, mb())), 25);

const norm = (s) => s.replace(/[*#|_]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

// 1 - normalised edit distance, on characters (Bangla-safe: compares code points).
function similarity(a, b) {
  const x = [...norm(a)];
  const y = [...norm(b)];
  if (!x.length && !y.length) return 1;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= y.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.round((1 - prev[y.length] / Math.max(x.length, y.length)) * 1000) / 1000;
}

// Share of the truth's key fields (accounts, amounts, transfer ids, dates) that OCR also found.
function fieldRecall(truth, got) {
  const t = extractFields(truth);
  const g = extractFields(got);
  const keys = ['accounts', 'amounts', 'transferRefs', 'dates'];
  const want = keys.flatMap((k) => t[k].map((v) => `${k}:${v}`));
  if (!want.length) return null;
  const have = new Set(keys.flatMap((k) => g[k].map((v) => `${k}:${v}`)));
  return { found: want.filter((v) => have.has(v)).length, of: want.length };
}

async function textLayer(data) {
  const pdf = await getDocumentProxy(Uint8Array.from(data), { verbosity: 0 });
  return (await extractText(pdf, { mergePages: true })).text;
}

function drawBangla(text) {
  GlobalFonts.registerFromPath('C:/Windows/Fonts/NIRMALA.TTF', 'Nirmala UI');
  const width = 1700;
  const ctx0 = createCanvas(10, 10).getContext('2d');
  ctx0.font = '30px "Nirmala UI"';
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (ctx0.measureText(next).width > width - 120 && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const canvas = createCanvas(width, 80 + lines.length * 52);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111';
  ctx.font = '30px "Nirmala UI"';
  lines.forEach((l, i) => ctx.fillText(l, 60, 70 + i * 52));
  return canvas.toBuffer('image/png');
}

const results = { scale, rows: [] };
const startRss = mb();

// Cold start: the first call loads the engine and both language files.
const coldStart = Date.now();
await ocrImages([drawBangla('warm up')]);
results.coldStartMs = Date.now() - coldStart;

for (const id of ['BC-M03', 'BC-M04', 'BC-M02', 'OH-M03']) {
  const data = readFileSync(join(folder, `${id}.pdf`));
  const truth = await textLayer(data);
  const ocr = await ocrPdf(data, { scale });
  results.rows.push({ id, kind: 'text PDF rendered as image', pages: ocr.pages, ms: ocr.ms, msPerPage: Math.round(ocr.ms / ocr.pages), tesseractConfidence: ocr.confidence, similarity: similarity(truth, ocr.text), fields: fieldRecall(truth, ocr.text) });
}

{
  const data = readFileSync(join(folder, 'BC-C08.pdf'));
  const sha = createHash('sha256').update(data).digest('hex');
  const { rows } = await query('SELECT result FROM pdf_cache WHERE sha256 = $1', [sha]);
  const gemini = rows[0]?.result?.text ?? '';
  const ocr = await ocrPdf(data, { scale });
  const call = await query("SELECT latency_ms, usd FROM llm_calls WHERE stage = 'ocr' AND ok ORDER BY id LIMIT 1");
  results.rows.push({ id: 'BC-C08', kind: 'real scan (reference: Gemini)', pages: ocr.pages, ms: ocr.ms, msPerPage: ocr.ms, tesseractConfidence: ocr.confidence, similarity: similarity(gemini, ocr.text), fields: fieldRecall(gemini, ocr.text), geminiMs: call.rows[0]?.latency_ms ?? null, geminiUsd: Number(call.rows[0]?.usd ?? 0) });
}

{
  const { rows } = await query(
    "SELECT id, body FROM documents WHERE run_pk IS NULL AND extracted_via = 'text' AND language IN ('bn','mixed') ORDER BY id LIMIT 40",
  );
  const picked = rows
    .map((r) => ({ id: r.id, text: r.body.split('\n').filter((l) => /[\u0980-\u09FF]{3}/.test(l) && !/[A-Za-z]{3}/.test(l)).join('\n').replace(/[*#]/g, '').slice(0, 700) }))
    .filter((r) => r.text.length > 200)
    .slice(0, 3);
  for (const { id, text } of picked) {
    const t0 = Date.now();
    const ocr = await ocrImages([drawBangla(text)]);
    results.rows.push({ id, kind: 'Bangla text drawn as image', pages: 1, ms: Date.now() - t0, msPerPage: Date.now() - t0, tesseractConfidence: ocr.confidence, similarity: similarity(text, ocr.text), fields: null, sample: { truth: text.slice(0, 80), ocr: ocr.text.slice(0, 80) } });
  }
}

clearInterval(sampler);
results.memory = { startMb: startRss, peakMb: peak, addedMb: peak - startRss };
console.log(JSON.stringify(results, null, 2));
await closeOcr();
await pool.end();
