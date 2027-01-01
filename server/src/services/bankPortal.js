// Bank portal: a bank's cases, freezes and notices (F15, F16). Everything is scoped by the officer's bank.
import { query } from '../db.js';
import { maskPhones, maskText } from './phoneMask.js';

// ---------- Cross-bank redaction (R40), pure ----------
export const ACCOUNT = /\b(BC|DW|NB|OH|SK)-[A-Z0-9-]*[A-Z0-9]/g;

// Keeps the bank prefix and the last 2 characters: real ids are short (NB-4471), so more would reveal the account.
export const maskAccount = (id) => `${id.slice(0, 2)}-••${id.slice(3).slice(-2)}`;

const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);

// One redactor per request: it remembers what it hid, for `visibility`.
// people: [{ name, bankId }] of customers we know about, so their names are also removed from free text.
export function createRedactor({ bankId, banks, people = [] }) {
  const viewer = banks.find((b) => b.id === bankId);
  const prefix = viewer?.account_prefix.slice(0, 2);
  const bankName = (id) => banks.find((b) => b.id === id)?.name;
  const hidden = new Set();
  const owners = new Set();
  const hide = (field, owner) => {
    hidden.add(field);
    if (owner) owners.add(owner);
  };
  const label = (id) => `${bankName(id) ?? "Another bank's"} customer`;

  const ownNames = new Set(people.filter((p) => p.bankId === bankId).map((p) => p.name));
  const others = people
    .filter((p) => p.bankId !== bankId && p.name?.length > 2 && !ownNames.has(p.name))
    .sort((a, b) => b.name.length - a.name.length);

  function text(value) {
    if (typeof value !== 'string') return value ?? null;
    let out = maskText(value).replace(ACCOUNT, (id, p) => {
      if (p === prefix) return id;
      hide('accountIds', banks.find((b) => b.account_prefix.startsWith(p))?.id);
      return maskAccount(id);
    });
    for (const { name, bankId: owner } of others) {
      if (!out.includes(name)) continue;
      hide('customerName', owner);
      out = out.replaceAll(name, label(owner));
    }
    return out;
  }

  function deep(value) {
    if (typeof value === 'string') return text(value);
    if (Array.isArray(value)) return value.map(deep);
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deep(v)]));
    }
    return value;
  }

  const summary = (c) => ({ ...c, title: text(c.title), summary: text(c.summary) });
  const freeze = (f) => ({ ...f, accountId: text(f.accountId) });

  const message = (m) => {
    const own = m.bankId === bankId;
    if (!own && m.customerName) hide('customerName', m.bankId);
    return {
      ...m,
      customerName: own || !m.customerName ? m.customerName : label(m.bankId),
      text: text(m.text),
      transferRef: text(m.transferRef),
      attachments: deep(m.attachments),
      reply: text(m.reply),
    };
  };

  // A step with data.bankId holds that bank's own details: other banks see that it happened, not the details.
  const step = (s) => {
    const owner = s.data?.bankId;
    const foreign = owner && owner !== bankId;
    if (foreign) hide('steps.detail', owner);
    return {
      ...s,
      title: text(s.title),
      detail: foreign ? `${bankName(owner) ?? "Another bank's"} details are hidden` : text(s.detail),
      result: text(s.result),
      evidenceIds: deep(s.evidenceIds),
      data: foreign ? null : deep(s.data),
    };
  };

  function visibility(moneyPassedHere) {
    const short = viewer?.name.replace(/ (Bank|Wallet)$/, '');
    if (!hidden.size) return { hiddenFields: [], reason: `Nothing is hidden from ${viewer?.name} in this case.` };
    const names = [...owners].filter((id) => id !== bankId).map(bankName).filter(Boolean).sort();
    const whose = names.length ? `${list(names)}'s ` : "Another bank's "; // "Byte City Bank and Skyline Bank's": possessive on the last name
    const why = moneyPassedHere
      ? `You see amounts and hops because the money passed through a ${short} account.`
      : `You see this case because it also concerns ${viewer?.name}.`;
    return {
      hiddenFields: [...hidden].sort(),
      reason: `${whose}customer details are hidden from ${viewer?.name}. ${why}`,
    };
  }

  return { text, deep, summary, freeze, message, step, visibility };
}

// view: { case, steps, messages, freezes, trail, links } with everything unredacted.
export function redactCaseView(view, { bankId, banks, people = [] }) {
  const known = [...people, ...view.messages.map((m) => ({ name: m.customerName, bankId: m.bankId }))];
  const r = createRedactor({ bankId, banks, people: known });
  const moneyPassedHere =
    view.freezes.some((f) => f.bankId === bankId) ||
    !!view.trail?.hops.some((h) => h.fromBank === bankId || h.toBank === bankId);
  const out = {
    case: {
      ...r.summary(view.case),
      unsureAbout: r.deep(view.case.unsureAbout),
      messageToCaller: r.text(view.case.messageToCaller),
      reportToBank: r.text(view.case.reportToBank),
    },
    steps: view.steps.map(r.step),
    messages: view.messages.map(r.message),
    freezes: view.freezes.map(r.freeze),
    trail: view.trail && { hops: view.trail.hops.map((h) => ({ ...h, from: r.text(h.from), to: r.text(h.to) })) },
    links: view.links.map((l) => ({ ...l, accountId: r.text(l.accountId), reason: r.text(l.reason), title: r.text(l.title) })),
  };
  return { ...out, visibility: r.visibility(moneyPassedHere) };
}

// ---------- Trail ----------
const HOLDING = new Set(['ACTIVE', 'UNDER_REVIEW']);

// investigation: { hops } (also under `trail`), or the pipeline's { stolenTransfers, holders }.
export function buildTrail(investigation, freezes, banks) {
  const root = investigation?.trail ?? investigation;
  const hops = root?.hops ?? root?.stolenTransfers;
  if (!Array.isArray(hops)) return null;
  const holders = root.holders ?? investigation.holders ?? [];
  const bankOf = (account) =>
    holders.find((h) => h.accountId === account)?.bankId ??
    banks.find((b) => account?.startsWith(b.account_prefix))?.id ??
    null;
  const frozen = new Set(freezes.filter((f) => HOLDING.has(f.status)).map((f) => f.accountId));
  return {
    hops: hops.map((h) => ({
      ref: h.ref,
      from: h.from,
      fromBank: h.fromBank ?? bankOf(h.from),
      to: h.to,
      toBank: h.toBank ?? bankOf(h.to),
      amount: h.amount,
      at: h.at,
      frozen: frozen.has(h.to),
    })),
  };
}

// How many other cases lead to the same account (O1).
const withShared = (trail, links) =>
  trail && { hops: trail.hops.map((h) => ({ ...h, otherCases: links.filter((l) => l.accountId === h.to).length })) };

const ownersOf = (investigation) =>
  (investigation?.trail?.holders ?? investigation?.holders ?? []).map((h) => ({ name: h.owner, bankId: h.bankId }));

// ---------- Queries ----------
let bankCache; // fixed by the migration
const allBanks = async () => (bankCache ??= (await query('SELECT id, name, account_prefix FROM banks')).rows);

export function parseRunFilter(run) {
  if (run === undefined || run === '') return { mode: 'latest' };
  if (run === 'all') return { mode: 'all' };
  if (typeof run === 'string' && /^R-\d+$/.test(run)) return { mode: 'run', runId: run };
  return null;
}

const CASE_COLUMNS = `c.id, r.run_id AS "runId", c.city_case_id AS "cityCaseId", c.title, c.summary, c.kind, c.status,
  c.outcome, c.banks, c.amount_at_stake AS "amountAtStake", c.flags, c.cost_usd::float8 AS "costUsd",
  c.opened_city_at AS "openedCityAt", c.updated_at AS "updatedAt"`;

// The same run id can exist for another city key, so the newest run with that id wins.
async function findRun(filter) {
  const { rows } = await query(
    filter.mode === 'run'
      ? 'SELECT id, run_id FROM runs WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1'
      : 'SELECT id, run_id FROM runs WHERE run_id <> $1 ORDER BY created_at DESC LIMIT 1',
    [filter.mode === 'run' ? filter.runId : 'R-0'],
  );
  return rows[0];
}

export async function listCases(bankId, { status, flag, filter }) {
  const run = filter.mode === 'all' ? null : await findRun(filter);
  if (filter.mode !== 'all' && !run) return { runId: null, cases: [] };
  const [{ rows }, banks] = await Promise.all([
    query(
      `SELECT ${CASE_COLUMNS} FROM cases c JOIN runs r ON r.id = c.run_pk
       WHERE c.banks @> ARRAY[$1]::text[]
         AND ($2::uuid IS NULL OR c.run_pk = $2)
         AND ($3::text IS NULL OR (c.status = 'closed') = ($3 = 'closed'))
         AND ($4::text IS NULL OR $4 = ANY(c.flags))
       ORDER BY c.created_at DESC`,
      [bankId, run?.id ?? null, status ?? null, flag ?? null],
    ),
    allBanks(),
  ]);
  const { rows: people } = rows.length
    ? await query(
        `SELECT case_id, customer_name AS name, bank_id AS "bankId" FROM case_messages WHERE case_id = ANY($1::uuid[])`,
        [rows.map((c) => c.id)],
      )
    : { rows: [] };
  const cases = rows.map((c) =>
    createRedactor({ bankId, banks, people: people.filter((p) => p.case_id === c.id) }).summary(c),
  );
  return { runId: run?.run_id ?? null, cases };
}

const FREEZE_COLUMNS = `f.id, f.case_id AS "caseId", f.city_freeze_id AS "cityFreezeId", f.account_id AS "accountId",
  f.bank_id AS "bankId", f.amount, f.kind, f.status, f.basis, f.expires_city_at AS "expiresCityAt",
  f.created_at AS "createdAt"`;

export async function listFreezes(bankId, { status } = {}) {
  const [{ rows }, banks] = await Promise.all([
    query(
      `SELECT ${FREEZE_COLUMNS} FROM freezes f
       WHERE f.id IN (
           SELECT id FROM freezes WHERE bank_id = $1
           UNION SELECT x.id FROM cases c JOIN freezes x ON x.case_id = c.id WHERE c.banks @> ARRAY[$1]::text[])
         AND ($2::text IS NULL OR f.status = $2)
       ORDER BY f.created_at DESC`,
      [bankId, status ?? null],
    ),
    allBanks(),
  ]);
  return rows.map(createRedactor({ bankId, banks }).freeze);
}

// null when the case doesn't exist or doesn't concern this bank.
export async function getCase(bankId, caseId) {
  // to_jsonb(...) reads `investigation` and `reply` as null until migration 003 adds those columns.
  const { rows } = await query(
    `SELECT ${CASE_COLUMNS}, c.unsure_about AS "unsureAbout", c.message_to_caller AS "messageToCaller",
       c.report_to_bank AS "reportToBank", c.closed_city_at AS "closedCityAt",
       to_jsonb(c) -> 'investigation' AS investigation
     FROM cases c JOIN runs r ON r.id = c.run_pk
     WHERE c.id = $1 AND c.banks @> ARRAY[$2]::text[]`,
    [caseId, bankId],
  );
  if (!rows[0]) return null;
  const { investigation, ...found } = rows[0];

  const [steps, messages, freezes, links, banks] = await Promise.all([
    query(
      `SELECT id::int, city_at AS "cityAt", actor, title, detail, result, evidence_ids AS "evidenceIds",
         document_id AS "documentId", confidence::float8 AS confidence, unsure, data
       FROM case_steps WHERE case_id = $1 ORDER BY case_steps.id`,
      [caseId],
    ),
    query(
      `SELECT id::int, city_message_id AS "cityMessageId", bank_id AS "bankId", customer_name AS "customerName",
         language, text, transfer_ref AS "transferRef", attachments, to_jsonb(m) ->> 'reply' AS reply,
         created_at AS "createdAt"
       FROM case_messages m WHERE case_id = $1 ORDER BY m.id`,
      [caseId],
    ),
    query(`SELECT ${FREEZE_COLUMNS} FROM freezes f WHERE f.case_id = $1 ORDER BY f.created_at`, [caseId]),
    query(
      // Of a case that doesn't concern this bank, the officer learns only that it exists.
      `SELECT l.account_id AS "accountId", l.reason, o.id AS "caseId", o.city_case_id AS "cityCaseId", o.title, o.kind,
         o.status, o.outcome, o.amount_at_stake AS "amountAtStake"
       FROM case_links l
       LEFT JOIN cases o ON o.id = CASE WHEN l.case_a = $1 THEN l.case_b ELSE l.case_a END AND o.banks @> ARRAY[$2]::text[]
       WHERE $1 IN (l.case_a, l.case_b) ORDER BY l.account_id, o.created_at`,
      [caseId, bankId],
    ),
    allBanks(),
  ]);

  return redactCaseView(
    {
      case: found,
      steps: steps.rows,
      messages: messages.rows,
      freezes: freezes.rows,
      trail: withShared(buildTrail(investigation, freezes.rows, banks), links.rows),
      links: links.rows,
    },
    { bankId, banks, people: ownersOf(investigation) },
  );
}

// ---------- Notices (R35-R37) ----------
const NOTICE_COLUMNS = `id, title, body, times_quoted AS "timesQuoted", last_case_id AS "lastCaseId",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

const masked = (n) => n && { ...n, ...maskPhones({ title: n.title, body: n.body }) };

export async function listNotices(bankId) {
  const { rows } = await query(
    `SELECT ${NOTICE_COLUMNS} FROM notices WHERE bank_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC`,
    [bankId],
  );
  return rows.map(masked);
}

export async function createNotice(bankId, userId, { title, body }) {
  const { rows } = await query(
    `INSERT INTO notices (bank_id, title, body, created_by) VALUES ($1, $2, $3, $4) RETURNING ${NOTICE_COLUMNS}`,
    [bankId, maskText(title), maskText(body), userId],
  );
  return masked(rows[0]);
}

// undefined when the notice is another bank's, deleted or unknown.
export async function replaceNotice(bankId, id, { title, body }) {
  const { rows } = await query(
    `UPDATE notices SET title = $3, body = $4, updated_at = now()
     WHERE id = $2 AND bank_id = $1 AND deleted_at IS NULL RETURNING ${NOTICE_COLUMNS}`,
    [bankId, id, maskText(title), maskText(body)],
  );
  return masked(rows[0]);
}

export async function deleteNotice(bankId, id) {
  const { rows } = await query(
    `UPDATE notices SET deleted_at = now(), updated_at = now()
     WHERE id = $2 AND bank_id = $1 AND deleted_at IS NULL RETURNING id`,
    [bankId, id],
  );
  return rows.length > 0;
}
