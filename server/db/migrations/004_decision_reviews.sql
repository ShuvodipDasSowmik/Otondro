-- 004_decision_reviews: officer reviews of AI decisions (O3). Additive only.
-- One row of `corrections` is one review: CORRECT, or WRONG with what should have happened.

ALTER TABLE corrections
  ADD COLUMN verdict     text CHECK (verdict IN ('CORRECT','WRONG')),
  ADD COLUMN reason_code text,
  ADD COLUMN should_have text,
  ADD COLUMN note        text,                       -- masked before it is saved
  ADD COLUMN document_id text,                       -- governing document of the reviewed decision
  ADD COLUMN stale       boolean NOT NULL DEFAULT false; -- that document was replaced or withdrawn

-- One review per decision step.
CREATE UNIQUE INDEX corrections_step ON corrections (step_id) WHERE step_id IS NOT NULL;
