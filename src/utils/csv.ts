import { stringify } from 'csv-stringify/sync';
import { Measurement } from '../db';

/**
 * CSV column headers
 */
const CSV_HEADERS = [
  'timestamp',
  'weight_kg',
  'bf_pct',
  'water_pct',
  'muscle_pct',
  'bone_kg',
  'bmi',
  'bmr_kcal',
];

/**
 * Convert measurements array to CSV string.
 */
export function measurementsToCSV(measurements: Measurement[]): string {
  const records = measurements.map((m) => ({
    timestamp: m.ts ? new Date(m.ts).toISOString() : '',
    weight_kg: m.weight_kg,
    bf_pct: m.bf_pct,
    water_pct: m.water_pct,
    muscle_pct: m.muscle_pct,
    bone_kg: m.bone_kg,
    bmi: m.bmi,
    bmr_kcal: m.bmr_kcal,
  }));

  return stringify(records, {
    header: true,
    columns: CSV_HEADERS,
  });
}

/**
 * Generate a filename for the CSV export.
 */
export function generateCSVFilename(
  userId: number,
  since?: Date,
  until?: Date
): string {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  
  let suffix = '';
  if (since && until) {
    const sinceStr = since.toISOString().split('T')[0];
    const untilStr = until.toISOString().split('T')[0];
    suffix = `_${sinceStr}_to_${untilStr}`;
  } else if (since) {
    const sinceStr = since.toISOString().split('T')[0];
    suffix = `_from_${sinceStr}`;
  }
  
  return `measurements_${dateStr}${suffix}.csv`;
}
