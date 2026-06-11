import { Context, InputFile } from 'grammy';
import { config } from '../config';
import { getMeasurements, getRecentMeasurements, getUserFields } from '../db';
import { generateCSVFilename, measurementsToCSV } from '../utils/csv';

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
    const date = new Date(args[1]);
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
    await ctx.reply("❌ Couldn't identify your user.");
    return;
  }

  const { since, until, all } = parseExportArgs(text);

  try {
    const measurements = all
      ? await getMeasurements(userId)
      : await getMeasurements(userId, since, until);

    if (measurements.length === 0) {
      await ctx.reply('📭 No measurements to export for the selected period.');
      return;
    }

    const fields = await getUserFields(userId);
    const csv = measurementsToCSV(measurements, fields);
    const filename = generateCSVFilename(since, until);

    const buffer = Buffer.from(csv, 'utf-8');
    const file = new InputFile(buffer, filename);

    let periodText = '';
    if (all) {
      periodText = 'all measurements';
    } else if (since) {
      periodText = `since ${since.toLocaleDateString('en-GB')}`;
    }

    await ctx.replyWithDocument(file, {
      caption: `📊 Export: ${measurements.length} measurement(s) (${periodText})`,
    });
  } catch (error) {
    console.error('Error exporting data:', error);
    await ctx.reply('❌ Error exporting your data. Please try again later.');
  }
}

/**
 * Handle /history command.
 * Shows the last 5 measurements.
 */
export async function handleHistory(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;

  if (!userId) {
    await ctx.reply("❌ Couldn't identify your user.");
    return;
  }

  try {
    const [measurements, fields] = await Promise.all([
      getRecentMeasurements(userId, 5),
      getUserFields(userId),
    ]);

    if (measurements.length === 0) {
      await ctx.reply("📭 You don't have any measurements yet.");
      return;
    }

    const shown = fields.slice(0, 3);
    const lines = measurements.map((m, i) => {
      const date = m.ts ? new Date(m.ts).toLocaleDateString('en-GB') : '?';
      const summary = shown
        .filter((f) => m.data[f.key] !== undefined)
        .map((f) => `${m.data[f.key]}${f.unit ? ' ' + f.unit : ''} ${f.label.toLowerCase()}`)
        .join(' | ');
      return `${i + 1}. *${date}*: ${summary}`;
    });

    await ctx.reply(
      `📊 *Last ${measurements.length} measurement(s):*\n\n${lines.join('\n')}\n\nUse /export to get all your data as CSV.`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Error fetching history:', error);
    await ctx.reply('❌ Error fetching your history. Please try again later.');
  }
}

/**
 * Get export help text.
 */
export function getExportHelp(): string {
  return `📤 *Command /export*

Exports your measurements as a CSV file.

*Options:*
• \`/export\` - Last ${config.defaultExportDays} days
• \`/export all\` - All measurements
• \`/export 30d\` - Last 30 days
• \`/export since 2024-01-01\` - Since a specific date`;
}
