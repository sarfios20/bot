import { Pool, PoolClient } from 'pg';
import { config, DEFAULT_FIELDS, FieldDef } from './config';

// Connection pool
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseUrl.includes('localhost')
    ? false
    : { rejectUnauthorized: false },
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

export interface MeasurementRow {
  id?: number;
  user_id: number;
  ts?: Date;
  data: Record<string, number>;
}

export interface PendingConfirmation {
  user_id: number;
  data: Record<string, number>;
  warnings: string[];
}

// Initialize database: create tables and migrate legacy data if present
export async function initDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_fields (
        id         SERIAL PRIMARY KEY,
        user_id    BIGINT NOT NULL,
        position   INT NOT NULL,
        key        TEXT NOT NULL,
        label      TEXT NOT NULL,
        unit       TEXT,
        min_value  REAL,
        max_value  REAL,
        UNIQUE (user_id, key)
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_user_fields_user
      ON user_fields (user_id, position);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS measurements_v2 (
        id      SERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL,
        ts      TIMESTAMPTZ NOT NULL DEFAULT now(),
        data    JSONB NOT NULL
      );
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_measurements_v2_user_ts
      ON measurements_v2 (user_id, ts DESC);
    `);

    // Old pending confirmations (fixed columns) are throwaway state: drop them
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'pending_confirmations' AND column_name = 'weight_kg'
        ) THEN
          DROP TABLE pending_confirmations;
        END IF;
      END $$;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS pending_confirmations (
        user_id    BIGINT PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        data       JSONB NOT NULL,
        warnings   TEXT[] NOT NULL DEFAULT '{}'
      );
    `);

    await migrateLegacyMeasurements(client);

    console.log('Database initialized successfully');
  } finally {
    client.release();
  }
}

// One-time migration from the legacy fixed-column `measurements` table.
// The old table is kept untouched as a backup.
async function migrateLegacyMeasurements(client: PoolClient): Promise<void> {
  const legacy = await client.query(`SELECT to_regclass('measurements') AS t`);
  if (!legacy.rows[0]?.t) return;

  const count = await client.query(`SELECT count(*)::int AS n FROM measurements_v2`);
  if (count.rows[0].n > 0) return;

  const result = await client.query(`
    INSERT INTO measurements_v2 (user_id, ts, data)
    SELECT user_id, ts, jsonb_strip_nulls(jsonb_build_object(
      'weight', weight_kg,
      'body_fat', bf_pct,
      'water', water_pct,
      'muscle', muscle_pct,
      'bone', bone_kg,
      'bmi', bmi,
      'bmr', bmr_kcal
    ))
    FROM measurements
    ORDER BY ts ASC
  `);
  if (result.rowCount) {
    console.log(`Migrated ${result.rowCount} legacy measurement(s) to measurements_v2`);
  }
}

// ---------------------------------------------------------------------------
// Field definitions
// ---------------------------------------------------------------------------

// Get a user's fields, falling back to the defaults if they never customized
export async function getUserFields(userId: number): Promise<FieldDef[]> {
  const result = await pool.query<FieldDef>(
    `SELECT key, label, unit, min_value, max_value, position
     FROM user_fields WHERE user_id = $1 ORDER BY position`,
    [userId]
  );
  return result.rows.length > 0 ? result.rows : DEFAULT_FIELDS;
}

// Make sure the user has their own field rows (seed defaults on first edit)
export async function ensureCustomFields(userId: number): Promise<FieldDef[]> {
  const result = await pool.query<FieldDef>(
    `SELECT key, label, unit, min_value, max_value, position
     FROM user_fields WHERE user_id = $1 ORDER BY position`,
    [userId]
  );
  if (result.rows.length > 0) return result.rows;

  for (const f of DEFAULT_FIELDS) {
    await pool.query(
      `INSERT INTO user_fields (user_id, position, key, label, unit, min_value, max_value)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, f.position, f.key, f.label, f.unit, f.min_value, f.max_value]
    );
  }
  return getUserFields(userId);
}

function slugify(label: string): string {
  const base = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || 'field';
}

export async function addUserField(
  userId: number,
  attrs: { label: string; unit: string | null; min_value: number | null; max_value: number | null }
): Promise<FieldDef> {
  const fields = await ensureCustomFields(userId);

  const existingKeys = new Set(fields.map((f) => f.key));
  let key = slugify(attrs.label);
  let suffix = 2;
  while (existingKeys.has(key)) {
    key = `${slugify(attrs.label)}_${suffix++}`;
  }

  const position = fields.length + 1;
  const result = await pool.query<FieldDef>(
    `INSERT INTO user_fields (user_id, position, key, label, unit, min_value, max_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING key, label, unit, min_value, max_value, position`,
    [userId, position, key, attrs.label, attrs.unit, attrs.min_value, attrs.max_value]
  );
  return result.rows[0];
}

export async function updateUserField(
  userId: number,
  key: string,
  patch: Partial<Pick<FieldDef, 'label' | 'unit' | 'min_value' | 'max_value'>>
): Promise<void> {
  await ensureCustomFields(userId);

  const sets: string[] = [];
  const params: (string | number | null)[] = [userId, key];
  for (const [column, value] of Object.entries(patch)) {
    params.push(value as string | number | null);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return;

  await pool.query(
    `UPDATE user_fields SET ${sets.join(', ')} WHERE user_id = $1 AND key = $2`,
    params
  );
}

export async function moveUserField(userId: number, key: string, newPosition: number): Promise<void> {
  const fields = await ensureCustomFields(userId);
  const index = fields.findIndex((f) => f.key === key);
  if (index === -1) return;

  const target = Math.min(Math.max(newPosition, 1), fields.length) - 1;
  const [moved] = fields.splice(index, 1);
  fields.splice(target, 0, moved);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < fields.length; i++) {
      await client.query(
        `UPDATE user_fields SET position = $1 WHERE user_id = $2 AND key = $3`,
        [i + 1, userId, fields[i].key]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Remove a field definition. Historical measurement data keeps the key
// and still shows up in exports as an extra column.
export async function removeUserField(userId: number, key: string): Promise<void> {
  await ensureCustomFields(userId);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM user_fields WHERE user_id = $1 AND key = $2`, [userId, key]);
    const remaining = await client.query<FieldDef>(
      `SELECT key FROM user_fields WHERE user_id = $1 ORDER BY position`,
      [userId]
    );
    for (let i = 0; i < remaining.rows.length; i++) {
      await client.query(
        `UPDATE user_fields SET position = $1 WHERE user_id = $2 AND key = $3`,
        [i + 1, userId, remaining.rows[i].key]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Delete the user's custom rows so they fall back to the defaults
export async function resetUserFields(userId: number): Promise<void> {
  await pool.query(`DELETE FROM user_fields WHERE user_id = $1`, [userId]);
}

// ---------------------------------------------------------------------------
// Measurements
// ---------------------------------------------------------------------------

export async function saveMeasurement(
  userId: number,
  data: Record<string, number>
): Promise<MeasurementRow> {
  const result = await pool.query<MeasurementRow>(
    `INSERT INTO measurements_v2 (user_id, data) VALUES ($1, $2) RETURNING *`,
    [userId, data]
  );
  return result.rows[0];
}

export async function getMeasurements(
  userId: number,
  since?: Date,
  until?: Date
): Promise<MeasurementRow[]> {
  let query = 'SELECT * FROM measurements_v2 WHERE user_id = $1';
  const params: (number | Date)[] = [userId];

  if (since) {
    params.push(since);
    query += ` AND ts >= $${params.length}`;
  }

  if (until) {
    params.push(until);
    query += ` AND ts <= $${params.length}`;
  }

  query += ' ORDER BY ts DESC';

  const result = await pool.query<MeasurementRow>(query, params);
  return result.rows;
}

export async function getRecentMeasurements(
  userId: number,
  limit: number = 5
): Promise<MeasurementRow[]> {
  const result = await pool.query<MeasurementRow>(
    `SELECT * FROM measurements_v2
     WHERE user_id = $1
     ORDER BY ts DESC
     LIMIT $2`,
    [userId, limit]
  );
  return result.rows;
}

// A single page of measurements (newest first), optionally restricted to a
// [since, until) window. Used by the entry editor's paginated lists.
export async function listMeasurementsPage(
  userId: number,
  opts: { limit: number; offset: number; since?: Date; until?: Date }
): Promise<MeasurementRow[]> {
  const params: (number | Date)[] = [userId];
  let query = 'SELECT * FROM measurements_v2 WHERE user_id = $1';
  if (opts.since) {
    params.push(opts.since);
    query += ` AND ts >= $${params.length}`;
  }
  if (opts.until) {
    params.push(opts.until);
    query += ` AND ts < $${params.length}`;
  }
  query += ' ORDER BY ts DESC';
  params.push(opts.limit);
  query += ` LIMIT $${params.length}`;
  params.push(opts.offset);
  query += ` OFFSET $${params.length}`;

  const result = await pool.query<MeasurementRow>(query, params);
  return result.rows;
}

// How many measurements a user has, optionally within a [since, until) window.
export async function countMeasurements(
  userId: number,
  since?: Date,
  until?: Date
): Promise<number> {
  const params: (number | Date)[] = [userId];
  let query = 'SELECT count(*)::int AS n FROM measurements_v2 WHERE user_id = $1';
  if (since) {
    params.push(since);
    query += ` AND ts >= $${params.length}`;
  }
  if (until) {
    params.push(until);
    query += ` AND ts < $${params.length}`;
  }
  const result = await pool.query<{ n: number }>(query, params);
  return result.rows[0].n;
}

// Months (in UTC) that have at least one measurement, newest first, with counts.
export async function getMeasurementMonths(
  userId: number
): Promise<{ year: number; month: number; count: number }[]> {
  const result = await pool.query<{ y: number; m: number; n: number }>(
    `SELECT EXTRACT(YEAR FROM ts AT TIME ZONE 'UTC')::int AS y,
            EXTRACT(MONTH FROM ts AT TIME ZONE 'UTC')::int AS m,
            count(*)::int AS n
     FROM measurements_v2 WHERE user_id = $1
     GROUP BY y, m ORDER BY y DESC, m DESC`,
    [userId]
  );
  return result.rows.map((r) => ({ year: r.y, month: r.m, count: r.n }));
}

export async function getMeasurementById(
  userId: number,
  id: number
): Promise<MeasurementRow | null> {
  const result = await pool.query<MeasurementRow>(
    'SELECT * FROM measurements_v2 WHERE user_id = $1 AND id = $2',
    [userId, id]
  );
  return result.rows[0] || null;
}

export async function updateMeasurementData(
  userId: number,
  id: number,
  data: Record<string, number>
): Promise<boolean> {
  const result = await pool.query(
    'UPDATE measurements_v2 SET data = $3 WHERE user_id = $1 AND id = $2',
    [userId, id, data]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deleteMeasurement(userId: number, id: number): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM measurements_v2 WHERE user_id = $1 AND id = $2',
    [userId, id]
  );
  return (result.rowCount ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Pending confirmations (out-of-range values waiting for re-entry)
// ---------------------------------------------------------------------------

export async function savePendingConfirmation(p: PendingConfirmation): Promise<void> {
  await pool.query(
    `INSERT INTO pending_confirmations (user_id, data, warnings)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       data = EXCLUDED.data,
       warnings = EXCLUDED.warnings,
       created_at = now()`,
    [p.user_id, p.data, p.warnings]
  );
}

export async function getPendingConfirmation(userId: number): Promise<PendingConfirmation | null> {
  const result = await pool.query<PendingConfirmation>(
    `SELECT user_id, data, warnings FROM pending_confirmations WHERE user_id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

export async function deletePendingConfirmation(userId: number): Promise<void> {
  await pool.query('DELETE FROM pending_confirmations WHERE user_id = $1', [userId]);
}

// Close pool (for graceful shutdown)
export async function closeDatabase(): Promise<void> {
  await pool.end();
}
