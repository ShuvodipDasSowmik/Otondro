// O1: which other cases lead to the same criminal account? Two victims stay two cases, but both folders say so.
import { query } from '../../db.js';
import { addStep, updateCase } from '../caseRecords.js';

// A theft reaches every account its money went to, and a release request the account that is frozen. At least one of two
// linked cases is a theft. Shops, agents, accounts that look honest and victims' own accounts connect nobody.
// The rules are those of POST /link-cases (mlserver), but here one question to the database is enough.
const FIND_LINKS = `
  WITH all_cases AS (
    SELECT id, kind, outcome, investigation AS facts FROM cases
    WHERE run_pk = (SELECT run_pk FROM cases WHERE id = $1) AND investigation IS NOT NULL
  ), reach AS (
    SELECT c.id, c.kind, c.facts, a->>'accountId' AS account
    FROM all_cases c, jsonb_array_elements(COALESCE(c.facts #> '{trace,accounts}', '[]')) a
    WHERE c.kind = 'THEFT' AND COALESCE(c.outcome, '') NOT IN ('REJECTED', 'DUPLICATE')
      AND a->>'shop' IS DISTINCT FROM 'yes' AND a->>'involvement' IS DISTINCT FROM 'unlikely' AND a->>'type' IS DISTINCT FROM 'AGENT'
    UNION ALL
    SELECT id, kind, facts, facts #>> '{trace,releaseTarget,accountId}' FROM all_cases WHERE kind = 'RELEASE_REQUEST'
  ), victims AS (
    SELECT jsonb_array_elements_text(facts->'own') AS account FROM all_cases WHERE kind = 'THEFT'
  )
  INSERT INTO case_links (case_a, case_b, account_id, reason)
  SELECT DISTINCT LEAST(me.id, other.id), GREATEST(me.id, other.id), me.account,
    CASE WHEN me.kind = other.kind THEN 'Stolen money of both cases reached ' || me.account || '.'
         ELSE 'Stolen money of one case reached ' || me.account || '. In the other, somebody asks us to release money there.' END
  FROM reach me JOIN reach other ON other.account = me.account AND other.id <> me.id
  WHERE me.id = $1 AND 'THEFT' IN (me.kind, other.kind)
    AND me.account NOT IN (SELECT account FROM victims)
    AND me.facts->>'duplicateOf' IS DISTINCT FROM other.id::text AND other.facts->>'duplicateOf' IS DISTINCT FROM me.id::text
  ON CONFLICT DO NOTHING RETURNING case_a, case_b, account_id, reason`;

// Called after every trace, when the facts are saved: of two cases at the same moment, the later one sees the other.
// An open case that got a new link is decided again by the next deadline check.
export async function linkSharedAccounts(caseId) {
  const { rows } = await query(FIND_LINKS, [caseId]);
  await Promise.all(rows.flatMap((link) => [link.case_a, link.case_b].flatMap((id) => [
    updateCase(id, { addFlags: ['linked'] }),
    addStep(id, { actor: 'system', title: 'Connected with another case', detail: link.reason, evidenceIds: [link.account_id] }),
  ])));
}
