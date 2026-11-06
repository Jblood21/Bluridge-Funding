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
  kind               TEXT NOT NULL DEFAULT 'statement' CHECK (kind IN ('statement','request','packet')),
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
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS source JSONB;
ALTER TABLE submissions ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE submissions DROP CONSTRAINT IF EXISTS submissions_kind_check;
ALTER TABLE submissions ADD CONSTRAINT submissions_kind_check CHECK (kind IN ('statement','request','packet'));

CREATE TABLE IF NOT EXISTS audit_log (
  id             BIGSERIAL PRIMARY KEY,
  at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor          TEXT NOT NULL,
  action         TEXT NOT NULL,
  submission_id  UUID,
  detail         TEXT
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);

CREATE TABLE IF NOT EXISTS indexnow_pages (
  url      TEXT PRIMARY KEY,
  sha      TEXT NOT NULL,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE indexnow_pages ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ;
ALTER TABLE indexnow_pages ADD COLUMN IF NOT EXISTS sent_sha TEXT;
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
