import {
  VALIDATION_RANGES,
  MEASUREMENT_FIELDS,
  MEASUREMENT_LABELS,
  MeasurementField,
} from '../config';

export interface ParsedMeasurement {
  weight: number;
  bf: number;
  water: number;
  muscle: number;
  bone: number;
  bmi: number;
  bmr: number;
}

export interface ValidationResult {
  valid: boolean;
  warnings: string[];
  measurement: ParsedMeasurement | null;
}

/**
 * Extract numbers from a text message.
 * Handles both . and , as decimal separators.
 * Returns an array of parsed numbers.
 */
export function extractNumbers(text: string): number[] {
  // Normalize: replace commas used as decimal separator with dots
  // But be careful not to replace commas used as separators
  
  // Strategy: split by whitespace and/or commas that are separators
  // A comma is a decimal separator if it's between digits: 82,5
  // A comma is a field separator if followed by space or another number
  
  // First, normalize decimal commas (digit,digit pattern)
  const normalized = text.replace(/(\d),(\d)/g, '$1.$2');
  
  // Now extract all numbers (including decimals)
  const matches = normalized.match(/-?\d+\.?\d*/g);
  
  if (!matches) return [];
  
  return matches.map((m) => parseFloat(m)).filter((n) => !isNaN(n));
}

/**
 * Parse a message and extract exactly 7 measurement values.
 * Returns null if not exactly 7 numbers are found.
 */
export function parseMessage(text: string): ParsedMeasurement | null {
  const numbers = extractNumbers(text);
  
  if (numbers.length < 7) {
    return null;
  }
  
  // Take the first 7 numbers
  const [weight, bf, water, muscle, bone, bmi, bmr] = numbers.slice(0, 7);
  
  return {
    weight,
    bf,
    water,
    muscle,
    bone,
    bmi,
    bmr,
  };
}

/**
 * Validate a measurement against defined ranges.
 * Returns validation result with warnings for out-of-range values.
 */
export function validateMeasurement(m: ParsedMeasurement): ValidationResult {
  const warnings: string[] = [];
  
  const checks: Array<{ field: MeasurementField; value: number }> = [
    { field: 'weight', value: m.weight },
    { field: 'bf', value: m.bf },
    { field: 'water', value: m.water },
    { field: 'muscle', value: m.muscle },
    { field: 'bone', value: m.bone },
    { field: 'bmi', value: m.bmi },
    { field: 'bmr', value: m.bmr },
  ];
  
  for (const { field, value } of checks) {
    const range = VALIDATION_RANGES[field];
    if (value < range.min || value > range.max) {
      const label = MEASUREMENT_LABELS[field];
      warnings.push(
        `⚠️ ${label}: ${value}${range.unit ? ' ' + range.unit : ''} está fuera del rango normal (${range.min}-${range.max}${range.unit ? ' ' + range.unit : ''})`
      );
    }
  }
  
  return {
    valid: warnings.length === 0,
    warnings,
    measurement: m,
  };
}

/**
 * Format a measurement for display in a message.
 */
export function formatMeasurement(m: ParsedMeasurement): string {
  return `📊 *Medición registrada:*

• Peso: ${m.weight} kg
• Grasa corporal: ${m.bf}%
• Agua corporal: ${m.water}%
• Masa muscular: ${m.muscle}%
• Masa ósea: ${m.bone} kg
• IMC: ${m.bmi}
• Metabolismo basal: ${m.bmr} kcal`;
}

/**
 * Check if a message looks like it could be measurement data.
 * Used to determine if we should try to parse it.
 */
export function looksLikeMeasurement(text: string): boolean {
  const numbers = extractNumbers(text);
  // At least 5 numbers suggests it might be measurement data
  return numbers.length >= 5;
}

/**
 * Get the expected format help message.
 */
export function getFormatHelp(): string {
  return `📋 *Formato esperado:*

Envía los 7 valores en una línea, separados por espacios o comas:

\`peso grasa agua músculo hueso IMC metabolismo\`

*Ejemplo:*
\`82.5 24.4 55.7 50.2 4.0 25.0 1600\`

*Valores:*
1. Peso (kg)
2. Grasa corporal (%)
3. Agua corporal (%)
4. Masa muscular (%)
5. Masa ósea (kg)
6. IMC
7. Metabolismo basal (kcal)`;
}
