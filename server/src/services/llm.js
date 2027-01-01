// Shared Gemini wrapper: structured JSON out, zod-validated, one retry, every attempt costed.
// Prompts, keys and file contents are never logged.
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { costUsd } from './llmCosts.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_CONCURRENT = 4;

const modelFor = (tier) =>
  ({
    light: config.GEMINI_MODEL_LIGHT,
    medium: config.GEMINI_MODEL_MEDIUM,
    heavy: config.GEMINI_MODEL_HEAVY,
  })[tier];

export class LlmError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'LlmError';
    this.code = 'LLM_FAILED';
    this.status = 502;
  }
}

function priceOverride(model) {
  if (!config.GEMINI_PRICES_JSON) return null;
  try {
    const entry = JSON.parse(config.GEMINI_PRICES_JSON)[model];
    const [i, o] = Array.isArray(entry) ? entry : [entry?.in, entry?.out];
    return Number.isFinite(i) && Number.isFinite(o) ? { in: i, out: o } : null;
  } catch {
    return null;
  }
}

// Prices come from llmCosts.js; GEMINI_PRICES_JSON overrides them per model id.
export function estimateUsd(model, tokensIn, tokensOut) {
  const price = priceOverride(model);
  return price ? (tokensIn * price.in + tokensOut * price.out) / 1_000_000 : costUsd(model, tokensIn, tokensOut);
}

let active = 0;
const waiting = [];
async function withSlot(fn) {
  if (active >= MAX_CONCURRENT) await new Promise((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await fn();
  } finally {
    // Hand the slot straight to the next waiter so a newcomer cannot jump the cap.
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

// Per model: request fields the API has rejected with a 400.
const unsupported = new Map();

function deriveJsonSchema(schema) {
  try {
    const { $schema, ...json } = z.toJSONSchema(schema);
    return json;
  } catch {
    return undefined;
  }
}

async function post(model, key, body, timeoutMs) {
  return withSlot(async () => {
    const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, ok: res.ok, data: await res.json().catch(() => null) };
  });
}

async function logCall({ runPk, caseId, stage, model, tokensIn, tokensOut, usd, latencyMs, ok }) {
  let id = null;
  try {
    const { rows } = await query(
      `INSERT INTO llm_calls (run_pk, case_id, stage, model, tokens_in, tokens_out, usd, latency_ms, ok)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [runPk, caseId, stage, model, tokensIn, tokensOut, usd, latencyMs, ok],
    );
    id = rows[0].id;
    if (caseId && usd > 0) {
      await query('UPDATE cases SET cost_usd = cost_usd + $1, updated_at = now() WHERE id = $2', [usd, caseId]);
    }
  } catch (err) {
    console.error('llm cost log failed:', err.message);
  }
  return id;
}

const toApiPart = (part) =>
  part.pdfBase64 ? { inlineData: { mimeType: 'application/pdf', data: part.pdfBase64 } } : { text: part.text };

/** Returns { data, usage: { tokensIn, tokensOut, usd, model, latencyMs, callIds } }. Usage covers all attempts.
 *  callIds are the llm_calls rows written (for attachLlmCalls). A thrown LlmError carries the same `usage`. */
export async function generateJson({
  tier,
  system,
  parts,
  schema,
  jsonSchema,
  stage,
  runPk = null,
  caseId = null,
  thinking = 'low',
  timeoutMs = 60000,
}) {
  const model = modelFor(tier);
  if (!model) throw new LlmError(`No model configured for tier "${tier}" (set GEMINI_MODEL_LIGHT/MEDIUM/HEAVY)`);
  if (!config.GEMINI_API_KEY) throw new LlmError('GEMINI_API_KEY is not set');

  const responseSchema = jsonSchema ?? deriveJsonSchema(schema);
  const userTurn = { role: 'user', parts: parts.map(toApiPart) };
  let contents = [userTurn];
  let key = config.GEMINI_API_KEY;
  const usage = { tokensIn: 0, tokensOut: 0, usd: 0, model, latencyMs: 0, callIds: [] };
  const started = Date.now();
  let failure = 'unknown error';

  for (let attempt = 1; attempt <= 2; ) {
    const skip = unsupported.get(model) ?? new Set();
    const generationConfig = { responseMimeType: 'application/json' };
    if (responseSchema && !skip.has('schema')) generationConfig.responseJsonSchema = responseSchema;
    if (thinking && !skip.has('thinking')) generationConfig.thinkingConfig = { thinkingLevel: thinking };
    const body = { contents, generationConfig };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const t0 = Date.now();
    let res;
    let tokensIn = 0;
    let tokensOut = 0;
    let data;
    let ok = false;
    let retryable = true;
    let badReply = null;
    try {
      res = await post(model, key, body, timeoutMs);
      const meta = res.data?.usageMetadata;
      tokensIn = meta?.promptTokenCount ?? 0;
      tokensOut = (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0);
      if (!res.ok) {
        failure = `HTTP ${res.status} ${String(res.data?.error?.message ?? '').slice(0, 200)}`.trim();
        retryable = res.status === 429 || res.status >= 500;
      } else {
        const text = (res.data?.candidates?.[0]?.content?.parts ?? [])
          .filter((p) => !p.thought && p.text)
          .map((p) => p.text)
          .join('');
        try {
          const parsed = JSON.parse(text);
          const checked = schema ? schema.safeParse(parsed) : { success: true, data: parsed };
          if (checked.success) {
            data = checked.data;
            ok = true;
          } else {
            failure = `output failed validation: ${z.prettifyError(checked.error).slice(0, 500)}`;
            badReply = text;
          }
        } catch {
          failure = `output was not valid JSON (${res.data?.candidates?.[0]?.finishReason ?? 'no candidate'})`;
          badReply = text;
        }
      }
    } catch (err) {
      res = null;
      failure = err.name === 'TimeoutError' ? `timed out after ${timeoutMs} ms` : `network error: ${err.message}`;
    }

    const usd = estimateUsd(model, tokensIn, tokensOut);
    usage.tokensIn += tokensIn;
    usage.tokensOut += tokensOut;
    usage.usd += usd;
    const callId = await logCall({ runPk, caseId, stage, model, tokensIn, tokensOut, usd, latencyMs: Date.now() - t0, ok });
    if (callId !== null) usage.callIds.push(callId);

    if (ok) {
      usage.latencyMs = Date.now() - started;
      return { data, usage };
    }

    // A rejected optional field is not a real attempt: drop it for this model and send again.
    if (res?.status === 400) {
      const rejected = [
        generationConfig.responseJsonSchema && /schema/i.test(failure) && 'schema',
        generationConfig.thinkingConfig && /thinking/i.test(failure) && 'thinking',
      ].filter(Boolean);
      if (rejected.length) {
        unsupported.set(model, new Set([...skip, ...rejected]));
        continue;
      }
    }
    if (!retryable || attempt === 2) break;

    if (res?.status === 429 && config.GEMINI_API_KEY_BACKUP) key = config.GEMINI_API_KEY_BACKUP;
    else if (res && (res.status === 429 || res.status >= 500)) await new Promise((r) => setTimeout(r, 1500));
    if (badReply !== null) {
      contents = [
        userTurn,
        { role: 'model', parts: [{ text: badReply || '{}' }] },
        { role: 'user', parts: [{ text: `That reply was rejected: ${failure}\nReturn only corrected JSON.` }] },
      ];
    }
    attempt++;
  }

  throw Object.assign(new LlmError(`Gemini call failed (${stage}, ${model}): ${failure}`), { usage });
}
