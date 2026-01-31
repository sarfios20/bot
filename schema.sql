-- Schema for Bioimpedance Telegram Bot
-- Run this script to create the required tables

-- Measurements table
CREATE TABLE IF NOT EXISTS measurements (
    id          SERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL,
    ts          TIMESTAMPTZ NOT NULL DEFAULT now(),
    weight_kg   REAL,
    bf_pct      REAL,
    water_pct   REAL,
    muscle_pct  REAL,
    bone_kg     REAL,
    bmi         REAL,
    bmr_kcal    REAL
);

-- Index for fast queries by user and date
CREATE INDEX IF NOT EXISTS idx_measurements_user_ts 
ON measurements (user_id, ts DESC);

-- Optional: Table for pending confirmations (values out of range)
CREATE TABLE IF NOT EXISTS pending_confirmations (
    id          SERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    weight_kg   REAL,
    bf_pct      REAL,
    water_pct   REAL,
    muscle_pct  REAL,
    bone_kg     REAL,
    bmi         REAL,
    bmr_kcal    REAL,
    warnings    TEXT[]
);

-- Index for cleanup of old pending confirmations
CREATE INDEX IF NOT EXISTS idx_pending_user 
ON pending_confirmations (user_id);
