-- 003_case_pipeline: a place for readings, replies, the money trail and the last verdict. Additive only.

ALTER TABLE case_messages
  ADD COLUMN reading jsonb,                         -- what the reader made of the message (types.js: Reading)
  ADD COLUMN reply   text;                          -- what we answered, when the message needed no case

ALTER TABLE cases
  ADD COLUMN investigation jsonb,                   -- stolen payments, money trail, files read (written by intake and tracing)
  ADD COLUMN judgement     jsonb;                   -- last verdict and a hash of the facts behind it (written by decide)

-- One checked summary of each bank's rules. run_pk NULL = library, otherwise after a rule change in that run.
CREATE TABLE rule_sheets (
  id          bigserial PRIMARY KEY,
  bank_id     text NOT NULL REFERENCES banks(id),
  run_pk      uuid REFERENCES runs(id) ON DELETE CASCADE,
  sheet       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rule_sheets_library ON rule_sheets (bank_id) WHERE run_pk IS NULL;
CREATE UNIQUE INDEX rule_sheets_run ON rule_sheets (run_pk, bank_id) WHERE run_pk IS NOT NULL;

ALTER TABLE corrections
  ADD COLUMN kind        text,                      -- SHOULD_NOT_FREEZE | SHOULD_FREEZE | WRONG_AMOUNT | WRONG_DOCUMENT | WRONG_OUTCOME | WRONG_RELEASE
  ADD COLUMN fingerprint jsonb;                     -- the facts of the corrected case, to find similar ones
