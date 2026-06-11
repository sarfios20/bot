import { stringify } from 'csv-stringify/sync';
import { FieldDef } from '../config';
import { MeasurementRow } from '../db';

/**
 * Convert measurements to a CSV string.
 * Columns: timestamp, then the user's current fields in order, then any
 * historical keys present in the data but no longer configured.
 */
export function measurementsToCSV(measurements: MeasurementRow[], fields: FieldDef[]): string {
  const fieldKeys = fields.map((f) => f.key);

  const extraKeys = new Set<string>();
  for (const m of measurements) {
    for (const key of Object.keys(m.data)) {
      if (!fieldKeys.includes(key)) extraKeys.add(key);
    }
  }

  const columns = ['timestamp', ...fieldKeys, ...[...extraKeys].sort()];

  const records = measurements.map((m) => {
    const record: Record<string, string | number> = {
      timestamp: m.ts ? new Date(m.ts).toISOString() : '',
    };
    for (const key of columns.slice(1)) {
      record[key] = m.data[key] ?? '';
    }
    return record;
  });

  return stringify(records, {
    header: true,
    columns,
  });
}

/**
 * Generate a filename for the CSV export.
 */
export function generateCSVFilename(since?: Date, until?: Date): string {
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
