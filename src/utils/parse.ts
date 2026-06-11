import { FieldDef } from '../config';

/**
 * Extract numbers from a text message.
 * Handles both . and , as decimal separators.
 */
export function extractNumbers(text: string): number[] {
  // Normalize decimal commas (digit,digit pattern) to dots
  const normalized = text.replace(/(\d),(\d)/g, '$1.$2');

  const matches = normalized.match(/-?\d+\.?\d*/g);

  if (!matches) return [];

  return matches.map((m) => parseFloat(m)).filter((n) => !isNaN(n));
}

/**
 * Parse a message into a values object keyed by field key.
 * Returns null if there are fewer numbers than fields.
 */
export function parseValues(text: string, fields: FieldDef[]): Record<string, number> | null {
  const numbers = extractNumbers(text);

  if (numbers.length < fields.length) {
    return null;
  }

  const values: Record<string, number> = {};
  fields.forEach((f, i) => {
    values[f.key] = numbers[i];
  });
  return values;
}

/**
 * Validate values against each field's optional min/max.
 * Returns a list of warnings (empty = all good).
 */
export function validateValues(values: Record<string, number>, fields: FieldDef[]): string[] {
  const warnings: string[] = [];

  for (const f of fields) {
    const value = values[f.key];
    if (value === undefined) continue;

    const belowMin = f.min_value !== null && value < f.min_value;
    const aboveMax = f.max_value !== null && value > f.max_value;
    if (belowMin || aboveMax) {
      const unit = f.unit ? ` ${f.unit}` : '';
      warnings.push(
        `⚠️ ${f.label}: ${value}${unit} is outside the expected range (${f.min_value ?? '?'}-${f.max_value ?? '?'}${unit})`
      );
    }
  }

  return warnings;
}

/**
 * Compare two value sets field by field (small float tolerance).
 */
export function valuesMatch(
  a: Record<string, number>,
  b: Record<string, number>,
  fields: FieldDef[]
): boolean {
  return fields.every((f) => {
    const va = a[f.key];
    const vb = b[f.key];
    if (va === undefined || vb === undefined) return false;
    return Math.abs(va - vb) < 0.01;
  });
}

/**
 * Format a values object for display in a message.
 */
export function formatValues(values: Record<string, number>, fields: FieldDef[]): string {
  const lines = fields
    .filter((f) => values[f.key] !== undefined)
    .map((f) => `• ${f.label}: ${values[f.key]}${f.unit ? ' ' + f.unit : ''}`);
  return `📊 *Measurement:*\n\n${lines.join('\n')}`;
}

/**
 * Check if a message looks like it could be measurement data.
 */
export function looksLikeMeasurement(text: string, fieldCount: number): boolean {
  const numbers = extractNumbers(text);
  // Close enough to the expected count to be worth parsing
  return numbers.length >= Math.max(1, fieldCount - 2);
}

/**
 * Build the expected-format help message from the user's fields.
 */
export function getFormatHelp(fields: FieldDef[]): string {
  const order = fields
    .map((f, i) => {
      const unit = f.unit ? ` (${f.unit})` : '';
      return `${i + 1}. ${f.label}${unit}`;
    })
    .join('\n');

  const example = fields
    .map((f) => {
      if (f.min_value !== null && f.max_value !== null) {
        const mid = (f.min_value + f.max_value) / 2;
        return mid >= 100 ? String(Math.round(mid)) : String(Math.round(mid * 10) / 10);
      }
      return '1.0';
    })
    .join(' ');

  return `📋 *Expected format:*

Send your ${fields.length} value(s) in one line, separated by spaces or commas:

*Example:*
\`${example}\`

*Values:*
${order}

Use /fields to change what you track.`;
}
