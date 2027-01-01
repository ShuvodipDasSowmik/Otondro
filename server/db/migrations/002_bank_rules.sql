-- 002_bank_rules: columns for document preparation and rule cards, plus a PDF read cache. Additive only.

ALTER TABLE documents
  ADD COLUMN doc_type        text,                  -- circular | manual | notice | other (from the id/title)
  ADD COLUMN applies_to_all  boolean NOT NULL DEFAULT false, -- city-wide documents (issuer CITY)
  ADD COLUMN fraud_related   boolean,
  ADD COLUMN topics          text[] NOT NULL DEFAULT '{}',
  ADD COLUMN summary         text,
  ADD COLUMN read_confidence numeric(4,3),
  ADD COLUMN prepare_error   text;

ALTER TABLE rule_cards
  ADD COLUMN applies_to_all  boolean NOT NULL DEFAULT false,
  ADD COLUMN effective       text,                  -- copied from the document, for precedence (later wins)
  ADD COLUMN doc_type        text,                  -- circular beats manual
  ADD COLUMN action          text,                  -- REQUEST_FREEZE | CONFIRM_FREEZE | RELEASE_FREEZE | ESCALATE | ASK_CALLER | SEND_CODE | WATCH_ACCOUNT | REPLY | NONE
  ADD COLUMN summary         text;

CREATE INDEX rule_cards_doc ON rule_cards (document_id);
CREATE INDEX rule_cards_run ON rule_cards (run_pk) WHERE run_pk IS NOT NULL;

-- Same file read twice (library PDF, or a caller re-sending a receipt) costs nothing the second time.
CREATE TABLE pdf_cache (
  sha256      text PRIMARY KEY,
  result      jsonb NOT NULL,                       -- { text, fields, via, confidence, pages, language }
  cost_usd    numeric(12,6) NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
