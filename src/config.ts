import dotenv from 'dotenv';

dotenv.config();

function getEnvVar(name: string, required: boolean = true): string {
  const value = process.env[name];
  if (required && !value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value || '';
}

function getEnvVarAsArray(name: string): number[] {
  const value = process.env[name];
  if (!value) return [];
  return value
    .split(',')
    .map((id) => parseInt(id.trim(), 10))
    .filter((id) => !isNaN(id));
}

export const config = {
  // Telegram Bot Token
  telegramToken: getEnvVar('TELEGRAM_TOKEN'),

  // PostgreSQL connection string
  databaseUrl: getEnvVar('DATABASE_URL'),

  // Admin user IDs (optional) - can export other users' data
  adminUserIds: getEnvVarAsArray('ADMIN_USER_IDS'),

  // Default export period in days
  defaultExportDays: 90,
};

// Validation ranges for measurements
export const VALIDATION_RANGES = {
  weight: { min: 30, max: 250, unit: 'kg' },
  bf: { min: 3, max: 60, unit: '%' },
  water: { min: 30, max: 80, unit: '%' },
  muscle: { min: 10, max: 80, unit: '%' },
  bone: { min: 0.5, max: 6, unit: 'kg' },
  bmi: { min: 10, max: 60, unit: '' },
  bmr: { min: 800, max: 5000, unit: 'kcal' },
};

// Measurement field names in order
export const MEASUREMENT_FIELDS = [
  'weight',
  'bf',
  'water',
  'muscle',
  'bone',
  'bmi',
  'bmr',
] as const;

export const MEASUREMENT_LABELS: Record<string, string> = {
  weight: 'Peso (kg)',
  bf: 'Grasa corporal (%)',
  water: 'Agua corporal (%)',
  muscle: 'Masa muscular (%)',
  bone: 'Masa ósea (kg)',
  bmi: 'IMC',
  bmr: 'Metabolismo basal (kcal)',
};

export type MeasurementField = (typeof MEASUREMENT_FIELDS)[number];
