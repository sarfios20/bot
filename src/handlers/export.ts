import { Context } from 'grammy';
import { InputFile } from 'grammy';
import { getMeasurements, getRecentMeasurements } from '../db';
import { measurementsToCSV, generateCSVFilename } from '../utils/csv';
import { config } from '../config';

/**
 * Parse export command arguments.
 * Supported formats:
 * - /export (default: last 90 days)
 * - /export all
 * - /export 30d
 * - /export since YYYY-MM-DD
 */
function parseExportArgs(text: string): { since?: Date; until?: Date; all?: boolean } {
  const args = text.split(/\s+/).slice(1); // Remove /export
  
  if (args.length === 0) {
    // Default: last 90 days
    const since = new Date();
    since.setDate(since.getDate() - config.defaultExportDays);
    return { since };
  }
  
  const firstArg = args[0].toLowerCase();
  
  if (firstArg === 'all') {
    return { all: true };
  }
  
  // Check for "30d" format
  const daysMatch = firstArg.match(/^(\d+)d$/);
  if (daysMatch) {
    const days = parseInt(daysMatch[1], 10);
    const since = new Date();
    since.setDate(since.getDate() - days);
    return { since };
  }
  
  // Check for "since YYYY-MM-DD" format
  if (firstArg === 'since' && args[1]) {
    const dateStr = args[1];
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
      return { since: date };
    }
  }
  
  // Try to parse as date directly
  const date = new Date(firstArg);
  if (!isNaN(date.getTime())) {
    return { since: date };
  }
  
  // Invalid format - return default
  const since = new Date();
  since.setDate(since.getDate() - config.defaultExportDays);
  return { since };
}

/**
 * Handle /export command.
 */
export async function handleExport(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  const text = ctx.message?.text || '/export';

  if (!userId) {
    await ctx.reply('❌ No se pudo identificar tu usuario.');
    return;
  }

  const { since, until, all } = parseExportArgs(text);

  try {
    // Get measurements
    const measurements = all
      ? await getMeasurements(userId)
      : await getMeasurements(userId, since, until);

    if (measurements.length === 0) {
      await ctx.reply('📭 No hay mediciones para exportar en el período seleccionado.');
      return;
    }

    // Generate CSV
    const csv = measurementsToCSV(measurements);
    const filename = generateCSVFilename(userId, since, until);

    // Send file
    const buffer = Buffer.from(csv, 'utf-8');
    const file = new InputFile(buffer, filename);

    let periodText = '';
    if (all) {
      periodText = 'todas las mediciones';
    } else if (since) {
      periodText = `desde ${since.toLocaleDateString('es-ES')}`;
    }

    await ctx.replyWithDocument(file, {
      caption: `📊 Exportación: ${measurements.length} medición(es) (${periodText})`,
    });
  } catch (error) {
    console.error('Error exporting data:', error);
    await ctx.reply('❌ Error al exportar los datos. Inténtalo de nuevo más tarde.');
  }
}

/**
 * Handle /history command.
 * Shows the last 5 measurements.
 */
export async function handleHistory(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply('❌ No se pudo identificar tu usuario.');
    return;
  }

  try {
    const measurements = await getRecentMeasurements(userId, 5);

    if (measurements.length === 0) {
      await ctx.reply('📭 No tienes mediciones registradas aún.');
      return;
    }

    const lines = measurements.map((m, i) => {
      const date = m.ts ? new Date(m.ts).toLocaleDateString('es-ES') : '?';
      return `${i + 1}. *${date}*: ${m.weight_kg}kg | ${m.bf_pct}% grasa | IMC ${m.bmi}`;
    });

    await ctx.reply(
      `📊 *Últimas ${measurements.length} mediciones:*\n\n${lines.join('\n')}\n\nUsa /export para obtener todos los datos en CSV.`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error fetching history:', error);
    await ctx.reply('❌ Error al obtener el historial. Inténtalo de nuevo más tarde.');
  }
}

/**
 * Get export help text.
 */
export function getExportHelp(): string {
  return `📤 *Comando /export*

Exporta tus mediciones a un archivo CSV.

*Opciones:*
• \`/export\` - Últimos ${config.defaultExportDays} días
• \`/export all\` - Todas las mediciones
• \`/export 30d\` - Últimos 30 días
• \`/export since 2024-01-01\` - Desde fecha específica`;
}
