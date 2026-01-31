import { Pool, QueryResult } from 'pg';
import { config } from './config';

// Connection pool
const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseUrl.includes('localhost')
    ? false
    : { rejectUnauthorized: false },
});

// Test connection on startup
pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

export interface Measurement {
  id?: number;
  user_id: number;
  ts?: Date;
  weight_kg: number;
  bf_pct: number;
  water_pct: number;
  muscle_pct: number;
  bone_kg: number;
  bmi: number;
  bmr_kcal: number;
}

export interface PendingConfirmation {
  user_id: number;
  weight_kg: number;
  bf_pct: number;
  water_pct: number;
  muscle_pct: number;
  bone_kg: number;
  bmi: number;
  bmr_kcal: number;
  warnings: string[];
}

// Initialize database (create tables if they don't exist)
export async function initDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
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
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_measurements_user_ts 
      ON measurements (user_id, ts DESC);
    `);

    await client.query(`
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
    `);

    console.log('Database initialized successfully');
  } finally {
    client.release();
  }
}

// Save a measurement
export async function saveMeasurement(m: Measurement): Promise<Measurement> {
  const result = await pool.query<Measurement>(
    `INSERT INTO measurements (user_id, weight_kg, bf_pct, water_pct, muscle_pct, bone_kg, bmi, bmr_kcal)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [m.user_id, m.weight_kg, m.bf_pct, m.water_pct, m.muscle_pct, m.bone_kg, m.bmi, m.bmr_kcal]
  );
  return result.rows[0];
}

// Get measurements for a user with optional date filters
export async function getMeasurements(
  userId: number,
  since?: Date,
  until?: Date
): Promise<Measurement[]> {
  let query = 'SELECT * FROM measurements WHERE user_id = $1';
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

  const result = await pool.query<Measurement>(query, params);
  return result.rows;
}

// Get recent measurements (last N records)
export async function getRecentMeasurements(
  userId: number,
  limit: number = 5
): Promise<Measurement[]> {
  const result = await pool.query<Measurement>(
    `SELECT * FROM measurements 
     WHERE user_id = $1 
     ORDER BY ts DESC 
     LIMIT $2`,
    [userId, limit]
  );
  return result.rows;
}

// Save pending confirmation
export async function savePendingConfirmation(p: PendingConfirmation): Promise<void> {
  await pool.query(
    `INSERT INTO pending_confirmations 
     (user_id, weight_kg, bf_pct, water_pct, muscle_pct, bone_kg, bmi, bmr_kcal, warnings)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (user_id) DO UPDATE SET
       weight_kg = EXCLUDED.weight_kg,
       bf_pct = EXCLUDED.bf_pct,
       water_pct = EXCLUDED.water_pct,
       muscle_pct = EXCLUDED.muscle_pct,
       bone_kg = EXCLUDED.bone_kg,
       bmi = EXCLUDED.bmi,
       bmr_kcal = EXCLUDED.bmr_kcal,
       warnings = EXCLUDED.warnings,
       created_at = now()`,
    [p.user_id, p.weight_kg, p.bf_pct, p.water_pct, p.muscle_pct, p.bone_kg, p.bmi, p.bmr_kcal, p.warnings]
  );
}

// Get pending confirmation for a user
export async function getPendingConfirmation(userId: number): Promise<PendingConfirmation | null> {
  const result = await pool.query<PendingConfirmation>(
    `SELECT * FROM pending_confirmations WHERE user_id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

// Delete pending confirmation
export async function deletePendingConfirmation(userId: number): Promise<void> {
  await pool.query('DELETE FROM pending_confirmations WHERE user_id = $1', [userId]);
}

// Close pool (for graceful shutdown)
export async function closeDatabase(): Promise<void> {
  await pool.end();
}
