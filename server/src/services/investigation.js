// Follows stolen money with the ML service (mlserver): looks up what it asks for, and asks again until nothing is missing.
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../middleware/errors.js';
import { recordFailure, resolveFailures } from './caseRecords.js';
import { getAccount, getAccountTransfers, getRun, getTransfer } from './cityClient.js';
import { cityNow } from './cityClock.js';

const TIMEOUT_MS = 10_000;
const TRIES = 2;
const MAX_ROUNDS = 8;
const MAX_ACCOUNTS = 80; // about 25 seconds of look-ups at the city's speed limit
const COUNTING = ['REQUESTED', 'STARTING', 'ACTIVE', 'UNDER_REVIEW'];

// Only what this file and the gate rely on. The full shape is in docs/api-contract.md.
const answerSchema = z.looseObject({
  methodVersion: z.string(),
  needAccounts: z.array(z.string()),
  needTransfers: z.array(z.string()),
  accounts: z.array(z.looseObject({
    accountId: z.string(),
    freezeLimit: z.number().int().nonnegative(),
    involvement: z.enum(['likely', 'unclear', 'unlikely']),
  })),
});

async function analyze(body) {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(`${config.ML_SERVER_URL}/analyze`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return answerSchema.parse(await res.json());
    } catch (err) {
      if (tries === TRIES) throw new HttpError(503, `ML service: ${err.message}`, 'ML_UNAVAILABLE');
    }
  }
}

// Everything we have asked the banks to hold in this run, so the same money is never counted twice.
async function loadHolds(runPk, caseId) {
  const { rows } = await query(
    'SELECT account_id, amount, city_freeze_id, case_id FROM freezes WHERE run_pk = $1 AND status = ANY($2)',
    [runPk, COUNTING],
  );
  return rows.map((f) => ({
    accountId: f.account_id,
    amount: f.amount,
    freezeId: f.city_freeze_id,
    sameTheft: caseId != null && f.case_id === caseId,
  }));
}

// Callers name accounts and transfers that don't exist. That is a finding, not a failure.
async function lookUp(ids, read, found, notFound) {
  await Promise.all(ids.map(async (id) => {
    try {
      found.set(id, await read(id));
    } catch (err) {
      if (err.group !== 'rejected') throw err;
      notFound.add(id);
    }
  }));
}

async function readAccount(runId, accountId) {
  const [{ phone, owner, ...account }, transfers] = await Promise.all([
    getAccount(runId, accountId),
    getAccountTransfers(runId, accountId),
  ]);
  return { account, transfers };
}

// Returns the answer of POST /analyze, plus `notFound` (ids the city doesn't know) and `complete`
// (false: the trail is longer than we followed).
// records: keep it and pass it again, and only what is new is looked up. Delete an account from it to read it again.
export const newRecords = () => ({ accounts: new Map(), transfers: new Map() });

export async function investigate({
  runPk, runId, caseId = null, callerAccounts, reported = [], assess = [], records = newRecords(),
}) {
  const { accounts, transfers } = records;
  const notFound = new Set();
  const isNew = (found) => (id) => !found.has(id) && !notFound.has(id);
  let needAccounts = callerAccounts.filter(isNew(accounts));
  let needTransfers = [...new Set([...reported, ...assess])].filter(isNew(transfers));

  try {
    for (let round = 1; ; round++) {
      await Promise.all([
        lookUp(needAccounts, (id) => readAccount(runId, id), accounts, notFound),
        lookUp(needTransfers, (ref) => getTransfer(runId, ref), transfers, notFound),
      ]);
      const answer = await analyze({
        reported,
        assess,
        callerAccounts,
        accounts: [...accounts.values()],
        transfers: [...transfers.values()],
        holds: await loadHolds(runPk, caseId),
        now: cityNow(runPk) ?? (await getRun(runId)).at,
      });
      const missing = answer.needAccounts.filter(isNew(accounts));
      needAccounts = missing.slice(0, Math.max(0, MAX_ACCOUNTS - accounts.size));
      needTransfers = answer.needTransfers.filter(isNew(transfers));
      const nothingLeft = needAccounts.length + needTransfers.length === 0;
      if (nothingLeft || round === MAX_ROUNDS) {
        await resolveFailures({ runPk, caseId, kind: 'ml_error' });
        return { ...answer, notFound: [...notFound], complete: missing.length + needTransfers.length === 0 };
      }
    }
  } catch (err) {
    if (err.code === 'ML_UNAVAILABLE') await recordFailure({ runPk, caseId, kind: 'ml_error', detail: err.message });
    throw err;
  }
}
