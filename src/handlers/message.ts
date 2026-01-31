import { Context } from 'grammy';
import {
  parseMessage,
  validateMeasurement,
  formatMeasurement,
  looksLikeMeasurement,
  extractNumbers,
  getFormatHelp,
  ParsedMeasurement,
} from '../utils/parse';
import {
  saveMeasurement,
  savePendingConfirmation,
  getPendingConfirmation,
  deletePendingConfirmation,
  Measurement,
} from '../db';

/**
 * Handle incoming text messages.
 * Tries to parse measurement data and save it.
 */
export async function handleMessage(ctx: Context): Promise<void> {
  const text = ctx.message?.text;
  const userId = ctx.from?.id;

  if (!text || !userId) {
    return;
  }

  // Check if this might be a confirmation of pending data
  const pending = await getPendingConfirmation(userId);
  
  if (pending) {
    await handleConfirmation(ctx, text, pending);
    return;
  }

  // Check if message looks like measurement data
  if (!looksLikeMeasurement(text)) {
    return; // Ignore messages that don't look like measurements
  }

  // Try to parse the message
  const parsed = parseMessage(text);

  if (!parsed) {
    const numbers = extractNumbers(text);
    await ctx.reply(
      `❌ No pude extraer 7 valores de tu mensaje.\n\nEncontré ${numbers.length} número(s).\n\n${getFormatHelp()}`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Validate the measurement
  const validation = validateMeasurement(parsed);

  if (!validation.valid) {
    // Save pending confirmation and ask user to confirm
    await savePendingConfirmation({
      user_id: userId,
      weight_kg: parsed.weight,
      bf_pct: parsed.bf,
      water_pct: parsed.water,
      muscle_pct: parsed.muscle,
      bone_kg: parsed.bone,
      bmi: parsed.bmi,
      bmr_kcal: parsed.bmr,
      warnings: validation.warnings,
    });

    const warningsText = validation.warnings.join('\n');
    await ctx.reply(
      `⚠️ *Algunos valores parecen fuera de rango:*\n\n${warningsText}\n\n${formatMeasurement(parsed)}\n\n*Para confirmar y guardar, envía los mismos valores otra vez.*\n*Para cancelar, envía /cancel*`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Save the measurement
  await saveAndConfirm(ctx, userId, parsed);
}

/**
 * Handle confirmation of pending measurement.
 */
async function handleConfirmation(
  ctx: Context,
  text: string,
  pending: {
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
): Promise<void> {
  const userId = ctx.from!.id;

  // Check for cancel command
  if (text.toLowerCase().trim() === '/cancel') {
    await deletePendingConfirmation(userId);
    await ctx.reply('❌ Medición cancelada.');
    return;
  }

  // Try to parse the new message
  const parsed = parseMessage(text);

  if (!parsed) {
    await ctx.reply(
      '❌ No pude entender tu respuesta.\n\n*Para confirmar:* Envía los mismos 7 valores.\n*Para cancelar:* Envía /cancel',
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // Check if values match (allowing small floating point differences)
  const matches =
    Math.abs(parsed.weight - pending.weight_kg) < 0.01 &&
    Math.abs(parsed.bf - pending.bf_pct) < 0.01 &&
    Math.abs(parsed.water - pending.water_pct) < 0.01 &&
    Math.abs(parsed.muscle - pending.muscle_pct) < 0.01 &&
    Math.abs(parsed.bone - pending.bone_kg) < 0.01 &&
    Math.abs(parsed.bmi - pending.bmi) < 0.01 &&
    Math.abs(parsed.bmr - pending.bmr_kcal) < 0.01;

  if (matches) {
    // Values match - save the measurement
    await deletePendingConfirmation(userId);
    await saveAndConfirm(ctx, userId, parsed);
  } else {
    // Values don't match - treat as new measurement
    await deletePendingConfirmation(userId);
    
    // Validate the new measurement
    const validation = validateMeasurement(parsed);

    if (!validation.valid) {
      // Save new pending confirmation
      await savePendingConfirmation({
        user_id: userId,
        weight_kg: parsed.weight,
        bf_pct: parsed.bf,
        water_pct: parsed.water,
        muscle_pct: parsed.muscle,
        bone_kg: parsed.bone,
        bmi: parsed.bmi,
        bmr_kcal: parsed.bmr,
        warnings: validation.warnings,
      });

      const warningsText = validation.warnings.join('\n');
      await ctx.reply(
        `⚠️ *Nuevos valores detectados. Algunos parecen fuera de rango:*\n\n${warningsText}\n\n${formatMeasurement(parsed)}\n\n*Para confirmar y guardar, envía los mismos valores otra vez.*\n*Para cancelar, envía /cancel*`,
        { parse_mode: 'Markdown' }
      );
    } else {
      // New values are valid - save them
      await saveAndConfirm(ctx, userId, parsed);
    }
  }
}

/**
 * Save measurement and send confirmation message.
 */
async function saveAndConfirm(
  ctx: Context,
  userId: number,
  parsed: ParsedMeasurement
): Promise<void> {
  const measurement: Measurement = {
    user_id: userId,
    weight_kg: parsed.weight,
    bf_pct: parsed.bf,
    water_pct: parsed.water,
    muscle_pct: parsed.muscle,
    bone_kg: parsed.bone,
    bmi: parsed.bmi,
    bmr_kcal: parsed.bmr,
  };

  const saved = await saveMeasurement(measurement);

  await ctx.reply(
    `✅ *¡Medición guardada!*\n\n${formatMeasurement(parsed)}\n\n📅 ${new Date(saved.ts!).toLocaleString('es-ES')}`,
    { parse_mode: 'Markdown' }
  );
}
