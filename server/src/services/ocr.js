// Local OCR for scanned PDFs: render each page to an image, then read it with Tesseract (English + Bangla).
// Free per file; readPdf calls it before falling back to Gemini. One worker only, so memory stays bounded
// (Node, Python and everything else share ~512 MB on the Render free tier). The worker is closed after a
// few idle minutes and started again on the next scan.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorker } from 'tesseract.js';
import { getDocumentProxy, renderPageAsImage } from 'unpdf';

const require = createRequire(import.meta.url);
const LANGS = ['eng', 'ben'];
const SCALE = Number(process.env.OCR_SCALE) || 2; // PDF points (72 dpi) x scale; see README for the 2 vs 3 measurements
const MAX_PAGES = 12; // a caller's receipt or police report is a page or two; cap the worst case
const IDLE_MS = 5 * 60 * 1000;

// Tesseract wants every language in one folder; the data packages ship one folder each.
function langFolder() {
  const dir = join(tmpdir(), 'golden-hour-tessdata');
  mkdirSync(dir, { recursive: true });
  for (const code of LANGS) {
    const target = join(dir, `${code}.traineddata.gz`);
    if (existsSync(target)) continue;
    const { langPath } = require(`@tesseract.js-data/${code}`);
    copyFileSync(join(langPath, `${code}.traineddata.gz`), target);
  }
  return dir;
}

let workerPromise = null;
let idleTimer = null;
let queue = Promise.resolve(); // one page at a time through the single worker

function getWorker() {
  workerPromise ??= createWorker(LANGS, 1, {
    langPath: langFolder(),
    gzip: true,
    cachePath: join(tmpdir(), 'golden-hour-tess-cache'),
    errorHandler: () => undefined, // the job's own promise reports the error
  }).catch((err) => {
    workerPromise = null;
    throw err;
  });
  return workerPromise;
}

function scheduleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(closeOcr, IDLE_MS);
  idleTimer.unref?.();
}

export async function closeOcr() {
  clearTimeout(idleTimer);
  const pending = workerPromise;
  workerPromise = null;
  if (pending) await (await pending.catch(() => null))?.terminate();
}

async function renderPages(data, scale = SCALE) {
  const pdf = await getDocumentProxy(Uint8Array.from(data), { verbosity: 0 });
  const count = Math.min(pdf.numPages, MAX_PAGES);
  const images = [];
  for (let page = 1; page <= count; page += 1) {
    images.push(
      Buffer.from(
        await renderPageAsImage(pdf, page, { scale, canvasImport: () => import('@napi-rs/canvas') }),
      ),
    );
  }
  return { images, pages: pdf.numPages };
}

/** Reads images (PNG/JPEG buffers) one after another through the single worker. */
export async function ocrImages(images) {
  const run = queue.then(async () => {
    const worker = await getWorker();
    const texts = [];
    let confidenceSum = 0;
    for (const image of images) {
      const { data: out } = await worker.recognize(image);
      texts.push(out.text.trim());
      confidenceSum += out.confidence ?? 0;
    }
    return { texts, confidence: images.length ? confidenceSum / images.length / 100 : 0 };
  });
  queue = run.catch(() => undefined);
  try {
    const { texts, confidence } = await run;
    return { text: texts.join('\n\n').trim(), confidence: Math.round(confidence * 1000) / 1000 };
  } finally {
    scheduleClose();
  }
}

/**
 * Reads a PDF's pages as images. Returns text, Tesseract's mean word confidence (0..1), page count and timing.
 * Throws if rendering or the OCR engine fails; readPdf then falls back to Gemini.
 */
export async function ocrPdf(data, { scale = SCALE } = {}) {
  const started = Date.now();
  const { images, pages } = await renderPages(data, scale);
  const { text, confidence } = await ocrImages(images);
  return { text, confidence, pages, ms: Date.now() - started };
}
