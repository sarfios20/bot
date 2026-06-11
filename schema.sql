-- Schema for the Measurement Tracker Telegram Bot
-- The bot creates these tables automatically on startup (and migrates data
-- from the legacy fixed-column `measurements` table if it exists).
-- This file is reference documentation for fresh installs.

-- Per-user field definitions. Users with no rows here use the built-in
-- default bioimpedance fields; a private copy is created on first edit.
CREATE TABLE IF NOT EXISTS user_fields (
    id         SERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL,
    position   INT NOT NULL,
    key        TEXT NOT NULL,   -- stable identifier; survives renames
    label      TEXT NOT NULL,
    unit       TEXT,            -- NULL = unitless
    min_value  REAL,            -- NULL = no validation
    max_value  REAL,
    UNIQUE (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_user_fields_user
ON user_fields (user_id, position);

-- Measurements: one JSONB object per entry, keyed by field key
-- e.g. {"weight": 82.5, "body_fat": 24.4}
CREATE TABLE IF NOT EXISTS measurements_v2 (
    id      SERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    ts      TIMESTAMPTZ NOT NULL DEFAULT now(),
    data    JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_measurements_v2_user_ts
ON measurements_v2 (user_id, ts DESC);

-- Out-of-range values waiting for the user to re-send them as confirmation
CREATE TABLE IF NOT EXISTS pending_confirmations (
    user_id    BIGINT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    data       JSONB NOT NULL,
    warnings   TEXT[] NOT NULL DEFAULT '{}'
);
