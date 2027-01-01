// For the pipeline tests: made-up accounts and payments in the fake city, a stand-in for Gemini, and the real
// order of work. The stand-in for the ML service follows the money in the simplest possible way.
import { createServer } from 'node:http';
import { config } from '../../src/config.js';
import { query } from '../../src/db.js';

const START = Date.parse('2027-03-05T21:00:00+06:00');
export const at = (minute) => `${new Date(START + minute * 60_000 + 6 * 3_600_000).toISOString().slice(0, 19)}+06:00`;
const BANKS = { BC: 'BCB', DW: 'DOEL', NB: 'NEON', OH: 'OHB', SK: 'SKY', CA: 'CASH' };
const bankOf = (id) => BANKS[id.slice(0, 2)];

export function addAccount(city, id, fields = {}) {
  city.accounts.set(id, {
    account: {
      account_id: id, bank: bankOf(id), view: 'FULL', type: 'PERSONAL', opened: '2027-02-20', monthly: [], owner: 'Secret Owner',
      phone: '01XXX-555555', sim_changed: null, balance: 0, freezes: [], ...fields,
    },
    transfers: [],
  });
}

export function pay(city, ref, from, to, amount, minute, memo = '') {
  city.transfers.set(ref, {
    ref, at: at(minute), amount, memo, from_account: from, from_bank: bankOf(from), to_account: to, to_bank: bankOf(to),
  });
  for (const [id, dir, other] of [[from, 'OUT', to], [to, 'IN', from]]) {
    city.accounts.get(id)?.transfers.unshift({ ref, at: at(minute), dir, amount, other, other_bank: bankOf(other), memo });
  }
}

// A PDF with one page of plain text.
export function pdfOf(lines) {
  const content = `BT /F1 12 Tf 50 700 Td 16 TL ${lines.map((line) => `(${line}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const start = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const xref = offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(`${pdf}xref\n0 6\n0000000000 65535 f \n${xref}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`);
}

// ---------- Stand-in for POST /analyze ----------
export const ml = { down: false, requests: [] };
function analyze({ reported, assess = [], accounts, transfers, callerAccounts, holds }) {
  const known = new Map(accounts.map((a) => [a.account.account_id, a]));
  const rows = new Map(transfers.map((t) => [t.ref, t]));
  for (const { account, transfers: list } of accounts) {
    for (const t of list) {
      const [from, to] = t.dir === 'OUT' ? [account.account_id, t.other] : [t.other, account.account_id];
      rows.set(t.ref, { ref: t.ref, at: t.at, amount: t.amount, from_account: from, to_account: to });
    }
  }
  const all = [...rows.values()].sort((a, b) => a.at.localeCompare(b.at));
  const left = new Map();
  const got = new Map();
  const edges = [];
  for (const t of all) {
    const stolen = reported.includes(t.ref) ? t.amount : Math.min(t.amount, left.get(t.from_account) ?? 0);
    if (!stolen) continue;
    if (!reported.includes(t.ref)) left.set(t.from_account, left.get(t.from_account) - stolen);
    left.set(t.to_account, (left.get(t.to_account) ?? 0) + stolen);
    got.set(t.to_account, (got.get(t.to_account) ?? 0) + stolen);
    edges.push({ ref: t.ref, from: t.from_account, to: t.to_account, amount: t.amount, stolenAmount: stolen, at: t.at });
  }
  const reached = [...got.keys()].filter((id) => id !== 'CASH');
  const held = (id) => holds.filter((h) => h.accountId === id).reduce((sum, h) => sum + h.amount, 0);
  const judged = (ref) => {
    const t = rows.get(ref);
    const before = all.some((e) => e.from_account === t.from_account && e.to_account === t.to_account && e.at < t.at);
    return before
      ? { involvement: 'unlikely', factorsFor: [], factorsAgainst: [{ code: 'KNOWN_SENDER', text: 'Paid before.', evidenceIds: [ref] }], unsureAbout: [] }
      : { involvement: 'likely', factorsFor: [{ code: 'NEW_SENDER', text: 'Never paid before.', evidenceIds: [ref] }], factorsAgainst: [], unsureAbout: [] };
  };
  return {
    methodVersion: 'test', needTransfers: [...reported, ...assess].filter((ref) => !rows.has(ref)),
    needAccounts: reached.filter((id) => !known.has(id)),
    theft: { amount: 0, cashedOut: left.get('CASH') ?? 0, stillTraceable: 0 },
    accounts: reached.filter((id) => known.has(id)).map((id) => {
      const evidenceIds = edges.filter((e) => e.to === id).map((e) => e.ref);
      return {
        accountId: id, bankId: bankOf(id), received: got.get(id), stolenLeft: left.get(id), freezeLimit: Math.max(0, left.get(id) - held(id)),
        ...judged(evidenceIds[0]), maybeHonest: false, shop: known.get(id).account.type === 'BUSINESS' ? 'yes' : 'no',
        trailEnds: left.get(id) ? 'HELD' : 'MOVED_ON', evidenceIds,
      };
    }),
    assessed: assess.filter((ref) => rows.has(ref)).map((ref) => ({ ref, accountId: rows.get(ref).to_account, ...judged(ref) })),
    suggestions: all.filter((t) => callerAccounts.includes(t.from_account) && !reported.includes(t.ref) && t.amount >= 5000)
      .map((t) => ({ ref: t.ref, accountId: t.from_account, to: t.to_account, amount: t.amount, at: t.at, text: '' })),
    moneyMap: { nodes: [], edges }, problems: [],
  };
}

const mlServer = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks));
  ml.requests.push(body);
  res.writeHead(ml.down ? 500 : 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(ml.down ? {} : analyze(body)));
});

// ---------- Stand-in for Gemini: the reading that a test prepared for a text ----------
export const readings = new Map();
export let aiCalls = 0;
const realFetch = globalThis.fetch;

export async function startTown() {
  await new Promise((resolve) => mlServer.listen(0, '127.0.0.1', resolve));
  Object.assign(config, {
    ML_SERVER_URL: `http://127.0.0.1:${mlServer.address().port}`, GEMINI_API_KEY: 'test-only', GEMINI_MODEL_LIGHT: 'gemini-3.5-flash-lite',
  });
  globalThis.fetch = (url, options) => {
    if (!String(url).includes('generativelanguage')) return realFetch(url, options);
    aiCalls += 1;
    const text = JSON.parse(options.body).contents[0].parts[0].text.split('\n')[1];
    const reading = {
      language: 'banglish', intents: ['THEFT'], victimName: null, aboutSomeoneElse: false, givesOrders: false,
      summary: `Says: ${text}`, amountsInWords: [], ...readings.get(text),
    };
    return Promise.resolve(Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(reading) }] } }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 100 },
    }));
  };
}
export const stopTown = () => {
  globalThis.fetch = realFetch;
  return new Promise((resolve) => mlServer.close(resolve));
};

export const casesOf = async (runPk) => (await query('SELECT * FROM cases WHERE run_pk = $1 ORDER BY created_at', [runPk])).rows;
