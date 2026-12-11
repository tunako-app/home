-- Everything Home owns. Per-user rows are keyed by the user id and only ever read with the caller's id.
CREATE TABLE pins (
  user_id text PRIMARY KEY,
  apps    text[] NOT NULL
);

CREATE TABLE layouts (
  user_id text PRIMARY KEY,
  widgets jsonb NOT NULL
);

CREATE TABLE notification_prefs (
  user_id text PRIMARY KEY,
  prefs   jsonb NOT NULL
);

CREATE TABLE push_subscriptions (
  id          uuid PRIMARY KEY,
  user_id     text NOT NULL,
  platform    text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  endpoint    text NOT NULL,
  keys        jsonb,
  device_name text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);

-- Organization-wide settings: `audit_retention_months`, `notification_defaults`.
CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE tiles (
  id         uuid PRIMARY KEY,
  name       text NOT NULL,
  url        text NOT NULL,
  icon_url   text,
  group_ids  text[] NOT NULL DEFAULT '{}',
  position   integer NOT NULL DEFAULT 0
);

-- The unified audit journal: one row per event seen on the stream, plus Home's own changes.
-- `seq` is the arrival order the API pages on; `at` is the event's own time.
CREATE TABLE audit (
  seq      bigserial PRIMARY KEY,
  event_id text NOT NULL UNIQUE,
  at       timestamptz NOT NULL,
  app      text NOT NULL,
  type     text NOT NULL,
  subject  text NOT NULL,
  actor_id text NOT NULL
);
CREATE INDEX audit_at ON audit (at);

CREATE TABLE privacy_requests (
  id              uuid PRIMARY KEY,
  kind            text NOT NULL CHECK (kind IN ('access', 'erasure')),
  subject_user_id text NOT NULL,
  status          text NOT NULL DEFAULT 'collecting' CHECK (status IN ('collecting', 'ready', 'closed')),
  note            text,
  created_by      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz
);

-- One row per app, written when the request opens: an app that was not enabled then is `not-enabled`.
CREATE TABLE privacy_collection (
  request_id      uuid NOT NULL REFERENCES privacy_requests (id) ON DELETE CASCADE,
  app             text NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'done', 'partial', 'failed', 'not-enabled')),
  summary         text,
  export_file_urn text,
  PRIMARY KEY (request_id, app)
);

-- The last backup each app reported.
CREATE TABLE backups (
  app         text PRIMARY KEY,
  status      text NOT NULL CHECK (status IN ('ok', 'failed')),
  started_at  timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  size_bytes  bigint,
  message     text
);
