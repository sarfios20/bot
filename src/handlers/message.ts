import { Context } from 'grammy';
import { FieldDef } from '../config';
import {
  deletePendingConfirmation,
  getPendingConfirmation,
  getUserFields,
  PendingConfirmation,
  saveMeasurement,
  savePendingConfirmation,
} from '../db';
import {
  extractNumbers,
  formatValues,
  getFormatHelp,
  looksLikeMeasurement,
  parseValues,
  validateValues,
  valuesMatch,
} from '../utils/parse';
import { handleEditText, hasEditSession } from './edit';
import { handleWizardText, hasWizard } from './fields';

/**
 * Handle incoming text messages, by priority:
 * 1. Active /fields wizard
 * 2. Active /edit session (corrected values for an entry)
 * 3. Pending out-of-range confirmation
 * 4. New measurement data
 */
export async function handleMessage(ctx: Context): Promise<void> {
  const text = ctx.message?.text;
  const userId = ctx.from?.id;

  if (!text || !userId) {
    return;
  }

  if (hasWizard(userId)) {
    await handleWizardText(ctx);
    return;
  }

  if (hasEditSession(userId)) {
    await handleEditText(ctx);
    return;
  }

  const fields = await getUserFields(userId);

  const pending = await getPendingConfirmation(userId);
  if (pending) {
    await handleConfirmation(ctx, text, pending, fields);
    return;
  }

  if (!looksLikeMeasurement(text, fields.length)) {
    return; // Ignore messages that don't look like measurements
  }

  const values = parseValues(text, fields);

  if (!values) {
    const numbers = extractNumbers(text);
    await ctx.reply(
      `❌ I couldn't extract ${fields.length} values from your message.\n\nI found ${numbers.length} number(s).\n\n${getFormatHelp(fields)}`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  const warnings = validateValues(values, fields);

  if (warnings.length > 0) {
    await askForConfirmation(ctx, userId, values, warnings, fields);
    return;
  }

  await saveAndConfirm(ctx, userId, values, fields);
}

/**
 * Handle the reply to a pending out-of-range confirmation.
 */
async function handleConfirmation(
  ctx: Context,
  text: string,
  pending: PendingConfirmation,
  fields: FieldDef[]
): Promise<void> {
  const userId = ctx.from!.id;

  const values = parseValues(text, fields);

  if (!values) {
    await ctx.reply(
      "❌ I couldn't understand your reply.\n\n*To confirm:* send the same values again.\n*To cancel:* send /cancel",
      { parse_mode: 'Markdown' }
    );
    return;
  }

  await deletePendingConfirmation(userId);

  if (valuesMatch(values, pending.data, fields)) {
    // Same values sent twice: user confirmed
    await saveAndConfirm(ctx, userId, values, fields);
    return;
  }

  // Different values: treat as a new measurement
  const warnings = validateValues(values, fields);
  if (warnings.length > 0) {
    await askForConfirmation(ctx, userId, values, warnings, fields, true);
  } else {
    await saveAndConfirm(ctx, userId, values, fields);
  }
}

/**
 * Store a pending confirmation and warn the user.
 */
async function askForConfirmation(
  ctx: Context,
  userId: number,
  values: Record<string, number>,
  warnings: string[],
  fields: FieldDef[],
  isNew: boolean = false
): Promise<void> {
  await savePendingConfirmation({ user_id: userId, data: values, warnings });

  const intro = isNew
    ? '⚠️ *New values detected. Some look out of range:*'
    : '⚠️ *Some values look out of range:*';
  await ctx.reply(
    `${intro}\n\n${warnings.join('\n')}\n\n${formatValues(values, fields)}\n\n*To confirm and save, send the same values again.*\n*To cancel, send /cancel*`,
    { parse_mode: 'Markdown' }
  );
}

/**
 * Save measurement and send confirmation message.
 */
async function saveAndConfirm(
  ctx: Context,
  userId: number,
  values: Record<string, number>,
  fields: FieldDef[]
): Promise<void> {
  const saved = await saveMeasurement(userId, values);

  await ctx.reply(
    `✅ *Measurement saved!*\n\n${formatValues(values, fields)}\n\n📅 ${new Date(saved.ts!).toLocaleString('en-GB')}`,
    { parse_mode: 'Markdown' }
  );
}
