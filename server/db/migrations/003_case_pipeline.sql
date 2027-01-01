-- 003_case_pipeline: columns and one table for the case pipeline (docs/plans/M-case-pipeline.md). Additive only.

ALTER TABLE case_messages
  ADD COLUMN reading jsonb,                          -- Reading (pipeline/types.js), written by Part A
  ADD COLUMN reply   text;                           -- the reply we sent, written by Part B

ALTER TABLE cases
  ADD COLUMN investigation jsonb,                    -- money trail and account facts, written by Part A
  ADD COLUMN judgement     jsonb;                    -- last verdict + hash of its facts, written by Part B

CREATE TABLE rule_sheets (
  id          bigserial PRIMARY KEY,
  bank_id     text NOT NULL REFERENCES banks(id),
  run_pk      uuid REFERENCES runs(id) ON DELETE CASCADE,  -- NULL = library
  sheet       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rule_sheets_bank_run ON rule_sheets (bank_id, coalesce(run_pk::text, ''));

ALTER TABLE corrections
  ADD COLUMN kind        text,                       -- the mistake type, e.g. SHOULD_NOT_FREEZE
  ADD COLUMN fingerprint jsonb;                      -- facts of the corrected decision (O3)
