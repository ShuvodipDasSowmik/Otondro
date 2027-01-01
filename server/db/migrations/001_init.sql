-- 001_init: full schema for Golden Hour. Additive changes go in new files; never edit this one after it is applied.
-- Conventions: city ids (run_id "R-1", case ids, action ids, account ids) are kept as text exactly as the city sends them.
-- Our own rows use uuid / bigserial. Money is integer taka (the city API uses integers).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Banks and people ----------
CREATE TABLE banks (
  id              text PRIMARY KEY,                 -- BCB, DOEL, NEON, OHB, SKY
  name            text NOT NULL,
  account_prefix  text NOT NULL,                    -- BC-, DW-, NB-, OH-, SK-
  portal_status   text NOT NULL DEFAULT 'none' CHECK (portal_status IN ('none','pending','approved','suspended')),
  approved_at     timestamptz,
  suspended_at    timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

INSERT INTO banks (id, name, account_prefix) VALUES
  ('BCB',  'Byte City Bank',   'BC-'),
  ('DOEL', 'Doel Wallet',      'DW-'),
  ('NEON', 'Neon Bank',        'NB-'),
  ('OHB',  'Old Harbour Bank', 'OH-'),
  ('SKY',  'Skyline Bank',     'SK-');

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL,
  password_hash   text NOT NULL,
  full_name       text NOT NULL,
  job_title       text,
  role            text NOT NULL CHECK (role IN ('admin','bank_officer')),
  bank_id         text REFERENCES banks(id),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  failed_logins   integer NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  approved_at     timestamptz,
  approved_by     uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_role_bank CHECK (
    (role = 'admin' AND bank_id IS NULL) OR (role = 'bank_officer' AND bank_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));
CREATE INDEX users_bank ON users (bank_id, status);

-- ---------- Runs and the event inbox ----------
-- The city restarts run ids at R-1 per Test Runner container, and the Evaluator has its own R-1 (R6).
-- city_fp = short hash of CITY_URL + CITY_KEY, so the same run_id from another city/registration is a different run.
CREATE TABLE runs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_fp             text NOT NULL,
  source              text NOT NULL CHECK (source IN ('test_runner','evaluator')),
  run_id              text NOT NULL,                -- "R-1"
  status              text NOT NULL DEFAULT 'JOINING' CHECK (status IN ('JOINING','RUNNING','ENDED')),
  starts_at           text,                         -- city clock strings as sent
  ends_at             text,
  seconds_per_minute  integer,
  last_n              integer NOT NULL DEFAULT 0,   -- highest event number stored (catch-up after restart, R22)
  created_at          timestamptz NOT NULL DEFAULT now(),
  ended_at            timestamptz,
  UNIQUE (city_fp, run_id)
);

CREATE TABLE run_banks (                            -- BANK_JOINED tokens for this run
  run_pk      uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  bank_id     text NOT NULL REFERENCES banks(id),
  token       text NOT NULL,
  connected   boolean NOT NULL DEFAULT false,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_pk, bank_id)
);

CREATE TABLE events (
  id            bigserial PRIMARY KEY,
  run_pk        uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  n             integer NOT NULL,                   -- event number in the run: the dedupe key (R19)
  kind          text NOT NULL,                      -- BANK_JOINED, CONNECTION_CHECK, MESSAGE, CALLER_UPDATE, ACTION_RESULT, TRANSFER_SEEN, FREEZE_LAPSED, RULE_CHANGE, RUN_STARTED, RUN_ENDED
  city_at       text,
  payload       jsonb NOT NULL,                     -- stored with phone numbers masked (O4)
  status        text NOT NULL DEFAULT 'new' CHECK (status IN ('new','processing','done','failed','skipped')),
  attempts      integer NOT NULL DEFAULT 0,
  error         text,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  UNIQUE (run_pk, n)
);
CREATE INDEX events_queue ON events (status, id) WHERE status IN ('new','processing');

-- ---------- Cases ----------
CREATE TABLE cases (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_pk           uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  city_case_id     text,                            -- set once the city opens it
  title            text,
  summary          text,
  kind             text,                            -- THEFT, RELEASE_REQUEST, QUESTION, SPAM, UNKNOWN (our classification)
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closing','closed')),
  outcome          text,                            -- RECOVERED|PARTIAL|LOST|REJECTED|DUPLICATE|RELEASED|RELEASE_REFUSED
  banks            text[] NOT NULL DEFAULT '{}',    -- every bank the case touches: drives portal visibility
  amount_at_stake  integer,
  flags            text[] NOT NULL DEFAULT '{}',    -- urgent, unsure, linked
  unsure_about     text[] NOT NULL DEFAULT '{}',    -- R25
  message_to_caller text,
  report_to_bank   text,
  cost_usd         numeric(12,6) NOT NULL DEFAULT 0, -- R26: one number
  opened_city_at   text,
  closed_city_at   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_pk, city_case_id)
);
CREATE INDEX cases_run ON cases (run_pk, status);
CREATE INDEX cases_banks ON cases USING gin (banks);

CREATE TABLE case_messages (                        -- caller messages and answers attached to a case
  id             bigserial PRIMARY KEY,
  run_pk         uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  case_id        uuid REFERENCES cases(id) ON DELETE CASCADE,  -- null until linked, or for a plain reply
  city_message_id text NOT NULL,
  bank_id        text REFERENCES banks(id),
  customer_id    text,
  customer_name  text,
  language       text,                              -- bn, banglish, en, mixed
  text           text,                              -- phone numbers masked
  transfer_ref   text,
  attachments    jsonb NOT NULL DEFAULT '[]',       -- [{id,name,content_type,pages,extracted_via,ocr_confidence}]
  replied        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_pk, city_message_id)
);
CREATE INDEX case_messages_case ON case_messages (case_id);

CREATE TABLE case_steps (                           -- the timeline (R24, R25)
  id            bigserial PRIMARY KEY,
  case_id       uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  city_at       text,
  actor         text NOT NULL CHECK (actor IN ('event','ai','action','result','caller','officer','system')),
  title         text NOT NULL,
  detail        text,
  result        text,
  evidence_ids  text[] NOT NULL DEFAULT '{}',
  document_id   text,
  confidence    numeric(4,3),
  unsure        boolean NOT NULL DEFAULT false,
  data          jsonb,                              -- structured decision: factorsFor, factorsAgainst, etc.
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX case_steps_case ON case_steps (case_id, id);

CREATE TABLE case_links (                           -- O1 linked cases
  case_a      uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  case_b      uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  account_id  text NOT NULL,
  reason      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_a, case_b, account_id)
);

-- ---------- Actions and freezes ----------
CREATE TABLE actions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_pk           uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  case_id          uuid REFERENCES cases(id) ON DELETE CASCADE,
  idempotency_key  text NOT NULL,                   -- never send the same action twice (R20)
  type             text NOT NULL,                   -- WATCH_ACCOUNT|ASK_CALLER|REQUEST_FREEZE|CONFIRM_FREEZE|RELEASE_FREEZE|ESCALATE|SEND_CODE|LIST_REQUESTS
  request          jsonb NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','done','rejected','unknown','failed')),
  city_action_id   text,
  ready_at         text,
  result           jsonb,
  reason           text,                            -- rejection reason code from the city
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_pk, idempotency_key)
);
CREATE INDEX actions_case ON actions (case_id);
CREATE INDEX actions_city ON actions (run_pk, city_action_id);

CREATE TABLE freezes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_pk          uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  case_id         uuid REFERENCES cases(id) ON DELETE SET NULL,
  city_freeze_id  text,
  bank_id         text REFERENCES banks(id),
  account_id      text NOT NULL,
  amount          integer NOT NULL,
  kind            text CHECK (kind IN ('TEMPORARY','PERMANENT')),
  status          text NOT NULL CHECK (status IN ('REQUESTED','STARTING','ACTIVE','UNDER_REVIEW','LAPSED','RELEASED','REJECTED')),
  basis           text,                             -- the document id named in the request (R48)
  evidence        text[] NOT NULL DEFAULT '{}',
  expires_city_at text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_pk, city_freeze_id)
);
CREATE INDEX freezes_bank ON freezes (bank_id, status);
CREATE INDEX freezes_case ON freezes (case_id);

-- ---------- Bank documents and rule cards ----------
-- Library documents are the same every run (run_pk NULL). RULE_CHANGE documents are stored per run (R51).
CREATE TABLE documents (
  pk             bigserial PRIMARY KEY,
  id             text NOT NULL,                     -- city document id
  run_pk         uuid REFERENCES runs(id) ON DELETE CASCADE,
  bank_id        text REFERENCES banks(id),         -- inferred from the issuer
  issuer         text,
  title          text,
  issued         text,
  effective      text,
  replaces       text,
  withdrawn_at   text,
  language       text,
  status         text NOT NULL DEFAULT 'unprepared' CHECK (status IN ('unprepared','current','replaced','withdrawn','off_topic')),
  body           text,                              -- text as given, or extracted from the PDF
  extracted_via  text,                              -- text | pdf_text_layer | tesseract | llm
  attachment     jsonb,
  prepared_at    timestamptz
);
CREATE UNIQUE INDEX documents_library ON documents (id) WHERE run_pk IS NULL;
CREATE UNIQUE INDEX documents_run ON documents (run_pk, id) WHERE run_pk IS NOT NULL;
CREATE INDEX documents_bank ON documents (bank_id, status);

CREATE TABLE rule_cards (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id          text NOT NULL,
  run_pk               uuid REFERENCES runs(id) ON DELETE CASCADE,  -- NULL = library
  bank_id              text REFERENCES banks(id),
  topic                text NOT NULL,               -- freeze, confirm, release, approval, escalate, hours, other
  channel              text,
  conditions           jsonb NOT NULL DEFAULT '{}',
  evidence_required    text[] NOT NULL DEFAULT '{}', -- e.g. TRANSACTION_ID, POLICE_REPORT, transfer
  amount_max           integer,
  approval_above       integer,
  time_window          text,
  quote                text,
  active               boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rule_cards_lookup ON rule_cards (bank_id, topic, active);

-- ---------- Bank portal content ----------
CREATE TABLE notices (                              -- R35-R37: answer-only, never allow a freeze
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id       text NOT NULL REFERENCES banks(id),
  title         text NOT NULL,
  body          text NOT NULL,
  created_by    uuid REFERENCES users(id),
  times_quoted  integer NOT NULL DEFAULT 0,
  last_case_id  uuid REFERENCES cases(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX notices_bank ON notices (bank_id) WHERE deleted_at IS NULL;

CREATE TABLE corrections (                          -- O3 officer corrections
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id       uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  step_id       bigint REFERENCES case_steps(id) ON DELETE SET NULL,
  bank_id       text NOT NULL REFERENCES banks(id),
  officer_id    uuid NOT NULL REFERENCES users(id),
  reason        text NOT NULL,
  applied_in    uuid[] NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX corrections_bank ON corrections (bank_id, created_at DESC);

-- ---------- Cost and failures ----------
CREATE TABLE llm_calls (
  id          bigserial PRIMARY KEY,
  run_pk      uuid REFERENCES runs(id) ON DELETE CASCADE,
  case_id     uuid REFERENCES cases(id) ON DELETE SET NULL,
  stage       text NOT NULL,                        -- read, link, rule, judge, reply, ocr, prepare_docs
  model       text NOT NULL,
  tokens_in   integer NOT NULL DEFAULT 0,
  tokens_out  integer NOT NULL DEFAULT 0,
  usd         numeric(12,6) NOT NULL DEFAULT 0,
  latency_ms  integer,
  ok          boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX llm_calls_case ON llm_calls (case_id);
CREATE INDEX llm_calls_run ON llm_calls (run_pk, stage);

CREATE TABLE failures (
  id            bigserial PRIMARY KEY,
  run_pk        uuid REFERENCES runs(id) ON DELETE CASCADE,
  case_id       uuid REFERENCES cases(id) ON DELETE SET NULL,
  kind          text NOT NULL,                      -- bank_timeout, city_5xx, llm_error, rate_limit, duplicate_event, restart_catchup
  bank_id       text REFERENCES banks(id),
  detail        text,
  city_at       text,
  recovered     boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  recovered_at  timestamptz
);
CREATE INDEX failures_open ON failures (recovered, created_at DESC);
