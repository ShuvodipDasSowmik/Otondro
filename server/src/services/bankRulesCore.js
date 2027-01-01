// Deterministic parts of the bank rules module (no DB, no LLM, no config).

const BANKS = new Set(['BCB', 'DOEL', 'NEON', 'OHB', 'SKY']);

// CN-01: only the five banks and the City Banking Office (CITY) issue rules.
export function issuerScope(issuer) {
  if (BANKS.has(issuer)) return { bankId: issuer, appliesToAll: false, inForce: true };
  return { bankId: null, appliesToAll: issuer === 'CITY', inForce: issuer === 'CITY' };
}

export function docTypeOf(id = '') {
  if (/^CN-/.test(id)) return 'notice';
  if (/-C\d/.test(id)) return 'circular';
  if (/-M\d/.test(id)) return 'manual';
  return 'other';
}

// Map of document id -> 'current' | 'replaced' | 'off_topic'.
// A document replaces another only if it has force itself and comes from the same issuer.
export function libraryStatuses(documents) {
  const byId = new Map(documents.map((d) => [d.id, d]));
  const status = new Map(
    documents.map((d) => [d.id, issuerScope(d.issuer).inForce ? 'current' : 'off_topic']),
  );
  for (const d of documents) {
    const old = d.replaces && byId.get(d.replaces);
    if (old && status.get(d.id) !== 'off_topic' && old.issuer === d.issuer) status.set(old.id, 'replaced');
  }
  return status;
}

const TYPE_RANK = { circular: 0, notice: 1, manual: 2, other: 3 };

// Precedence: this run's cards first, then the bank's own rules before city-wide ones
// (a freeze basis must be a document of the bank that holds the account; CN-01's
// "later date wins" is stated within one bank), then the later effective date, then circular before manual.
export function byPrecedence(a, b) {
  return (
    Number(Boolean(b.runPk)) - Number(Boolean(a.runPk)) ||
    Number(Boolean(a.appliesToAll)) - Number(Boolean(b.appliesToAll)) ||
    (b.effective ?? '').localeCompare(a.effective ?? '') ||
    (TYPE_RANK[a.docType] ?? 3) - (TYPE_RANK[b.docType] ?? 3) ||
    (a.documentId ?? '').localeCompare(b.documentId ?? '')
  );
}

export function languageOf(text = '') {
  const bangla = text.match(/[\u0980-\u09FF]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  if (!bangla) return 'en';
  const ratio = bangla / (bangla + latin);
  if (ratio < 0.15) return 'en';
  return ratio > 0.85 ? 'bn' : 'mixed';
}

// Keeps the start and the end of a very long document.
export function truncateBody(text, max = 60_000) {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.8);
  return `${text.slice(0, head)}\n[... middle of the document left out ...]\n${text.slice(head - max)}`;
}
