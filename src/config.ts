import dotenv from 'dotenv';

dotenv.config();

function getEnvVar(name: string, required: boolean = true): string {
  const value = process.env[name];
  if (required && !value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value || '';
}

export const config = {
  // Telegram Bot Token
  telegramToken: getEnvVar('TELEGRAM_TOKEN'),

  // PostgreSQL connection string
  databaseUrl: getEnvVar('DATABASE_URL'),

  // Default export period in days
  defaultExportDays: 90,
};

// A user-configurable measurement field.
// `key` is a stable internal identifier: renaming a field keeps its key,
// so historical data stays attached to it.
export interface FieldDef {
  key: string;
  label: string;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
  position: number;
}

// Fields used for any user who hasn't customized their own.
// A user's private copy is created on first edit.
export const DEFAULT_FIELDS: FieldDef[] = [
  { position: 1, key: 'weight', label: 'Weight', unit: 'kg', min_value: 30, max_value: 250 },
  { position: 2, key: 'body_fat', label: 'Body fat', unit: '%', min_value: 3, max_value: 60 },
  { position: 3, key: 'water', label: 'Body water', unit: '%', min_value: 30, max_value: 80 },
  { position: 4, key: 'muscle', label: 'Muscle mass', unit: '%', min_value: 10, max_value: 80 },
  { position: 5, key: 'bone', label: 'Bone mass', unit: 'kg', min_value: 0.5, max_value: 6 },
  { position: 6, key: 'bmi', label: 'BMI', unit: null, min_value: 10, max_value: 60 },
  { position: 7, key: 'bmr', label: 'BMR', unit: 'kcal', min_value: 800, max_value: 5000 },
];

// Limits for user-provided field attributes
export const MAX_LABEL_LENGTH = 30;
export const MAX_UNIT_LENGTH = 10;
export const MAX_FIELDS = 20;
