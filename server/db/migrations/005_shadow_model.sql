-- 005_shadow_model: the shadow model for officer corrections (O3, phase 3). Additive only.

CREATE TABLE shadow_models (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family     text NOT NULL,              -- 'all': one model, the decision family is a feature
  trained_at timestamptz NOT NULL DEFAULT now(),
  params     jsonb NOT NULL,             -- weights, bias, feature names, scaling
  stats      jsonb NOT NULL              -- training size, held-out accuracy, log-loss, baseline
);

CREATE INDEX shadow_models_latest ON shadow_models (trained_at DESC);

CREATE TABLE shadow_predictions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id     uuid REFERENCES cases(id) ON DELETE CASCADE,
  step_id     bigint,
  family      text NOT NULL,
  probability double precision NOT NULL CHECK (probability BETWEEN 0 AND 1),
  model_id    uuid NOT NULL REFERENCES shadow_models(id) ON DELETE CASCADE,
  pattern     jsonb NOT NULL,            -- fixed words and numbers only: no names, phones or account ids
  created_at  timestamptz NOT NULL DEFAULT now()
);
