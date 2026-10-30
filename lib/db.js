'use strict';
const config = require('./config');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS otp_codes (
  id          BIGSERIAL PRIMARY KEY,
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  used        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_codes_email_idx ON otp_codes (email, created_at DESC);

CREATE TABLE IF NOT EXISTS submissions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ,
  kind               TEXT NOT NULL DEFAULT 'statement' CHECK (kind IN ('statement','request')),
  notice_ok          BOOLEAN,
  name               TEXT,
  business           TEXT,
  email              TEXT NOT NULL,
  phone              TEXT,
  address            TEXT,
  as_of              TEXT,
  total_assets       BIGINT,
  total_liabilities  BIGINT,
  net_worth          BIGINT,
  annual_income      BIGINT,
  consent_text       TEXT NOT NULL,
  consent_version    TEXT NOT NULL,
  payload            JSONB NOT NULL,
  pdf                BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS submissions_created_idx ON submissions (created_at DESC);
CREATE INDEX IF NOT EXISTS submissions_email_idx ON submissions (email, created_at DESC);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'statement';
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS notice_ok BOOLEAN;
ALTER TABLE submissions ALTER COLUMN expires_at DROP NOT NULL;

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  pw_hash       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
  must_change   BOOLEAN NOT NULL DEFAULT FALSE,
  token_ver     INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS user_id BIGINT;

CREATE TABLE IF NOT EXISTS events (
  id       BIGSERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  type     TEXT NOT NULL,
  user_id  BIGINT,
  detail   TEXT
);
CREATE INDEX IF NOT EXISTS events_at_idx ON events (at DESC);
CREATE INDEX IF NOT EXISTS events_type_idx ON events (type, at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id             BIGSERIAL PRIMARY KEY,
  at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor          TEXT NOT NULL,
  action         TEXT NOT NULL,
  submission_id  UUID,
  detail         TEXT
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);
`;

// Production uses Postgres (DATABASE_URL). Tests use an in-memory Postgres (PGlite) so no server is needed.
async function connect() {
  let db;
  if (config.databaseUrl) {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: config.databaseUrl, max: 8 });
    db = { query: (text, params) => pool.query(text, params), close: () => pool.end() };
  } else if (!config.isProd) {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite();
    db = { query: (text, params) => lite.query(text, params), close: () => lite.close() };
  } else {
    throw new Error('DATABASE_URL is required in production');
  }
  await db.query('SELECT 1');
  // Run each statement separately so both drivers accept the schema.
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt);
  return db;
}

module.exports = { connect };
