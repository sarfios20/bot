import { Context, InlineKeyboard } from 'grammy';
import { FieldDef, MAX_FIELDS, MAX_LABEL_LENGTH, MAX_UNIT_LENGTH } from '../config';
import {
  addUserField,
  ensureCustomFields,
  getUserFields,
  moveUserField,
  removeUserField,
  resetUserFields,
  updateUserField,
} from '../db';
import { extractNumbers } from '../utils/parse';

// ---------------------------------------------------------------------------
// Wizard state (in-memory; lost on restart, which is fine for throwaway state)
// ---------------------------------------------------------------------------

type WizardStep =
  | 'add_name'
  | 'add_unit'
  | 'add_range'
  | 'edit_name'
  | 'edit_unit'
  | 'edit_range'
  | 'edit_position';

interface WizardState {
  step: WizardStep;
  draft: {
    key?: string;
    label?: string;
    unit?: string | null;
    min_value?: number | null;
    max_value?: number | null;
  };
}

const sessions = new Map<number, WizardState>();

export function hasWizard(userId: number): boolean {
  return sessions.has(userId);
}

export function clearWizard(userId: number): void {
  sessions.delete(userId);
}

// ---------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------

// Strip Markdown control characters from user-provided text
function sanitize(text: string, maxLength: number): string {
  return text.replace(/[*_`\[\]]/g, '').trim().slice(0, maxLength).trim();
}

function describeField(f: FieldDef): string {
  const unit = f.unit ? ` (${f.unit})` : '';
  const range =
    f.min_value !== null || f.max_value !== null
      ? ` · valid ${f.min_value ?? '?'}-${f.max_value ?? '?'}`
      : ' · no validation';
  return `${f.position}. ${f.label}${unit}${range}`;
}

function menuText(fields: FieldDef[]): string {
  const lines = fields.map(describeField).join('\n');
  return `📋 *Your measurement fields:*\n\n${lines}\n\nSend your ${fields.length} value(s) in this order to record a measurement.`;
}

function menuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('➕ Add field', 'f:add')
    .text('✏️ Edit field', 'f:edit')
    .row()
    .text('🗑 Remove field', 'f:rm')
    .text('↩️ Reset defaults', 'f:reset');
}

async function showMenu(ctx: Context, userId: number, editMessage: boolean): Promise<void> {
  const fields = await getUserFields(userId);
  const options = { parse_mode: 'Markdown' as const, reply_markup: menuKeyboard() };
  if (editMessage) {
    await ctx.editMessageText(menuText(fields), options);
  } else {
    await ctx.reply(menuText(fields), options);
  }
}

async function showPickList(
  ctx: Context,
  userId: number,
  prefix: 'e' | 'r',
  title: string
): Promise<void> {
  const fields = await ensureCustomFields(userId);
  const kb = new InlineKeyboard();
  for (const f of fields) {
    kb.text(`${f.position}. ${f.label}`, `f:${prefix}:${f.key}`).row();
  }
  kb.text('« Back', 'f:menu');
  await ctx.editMessageText(title, { reply_markup: kb });
}

function draftPreview(draft: WizardState['draft']): string {
  const unit = draft.unit ? ` (${draft.unit})` : '';
  const range =
    draft.min_value != null && draft.max_value != null
      ? `valid ${draft.min_value}-${draft.max_value}`
      : 'no validation';
  return `➕ *${draft.label}*${unit} · ${range}`;
}

// ---------------------------------------------------------------------------
// /fields command
// ---------------------------------------------------------------------------

export async function handleFieldsCommand(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;
  clearWizard(userId);
  await showMenu(ctx, userId, false);
}

// ---------------------------------------------------------------------------
// Button presses
// ---------------------------------------------------------------------------

export async function handleFieldsCallback(ctx: Context): Promise<void> {
  const data = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!data || !userId || !data.startsWith('f:')) return;

  await ctx.answerCallbackQuery();
  const [, action, key, attr] = data.split(':');

  switch (action) {
    case 'menu':
      clearWizard(userId);
      await showMenu(ctx, userId, true);
      break;

    case 'add': {
      const fields = await getUserFields(userId);
      if (fields.length >= MAX_FIELDS) {
        await ctx.editMessageText(`❌ You already have ${MAX_FIELDS} fields, that's the maximum.`);
        break;
      }
      sessions.set(userId, { step: 'add_name', draft: {} });
      await ctx.editMessageText(
        '➕ *Add a field*\n\nWhat is the name of the new field? (e.g. Waist)\n\nSend /cancel to stop.',
        { parse_mode: 'Markdown' }
      );
      break;
    }

    case 'add_save': {
      const draft = sessions.get(userId)?.draft;
      if (!draft?.label) {
        clearWizard(userId);
        await showMenu(ctx, userId, true);
        break;
      }
      const field = await addUserField(userId, {
        label: draft.label,
        unit: draft.unit ?? null,
        min_value: draft.min_value ?? null,
        max_value: draft.max_value ?? null,
      });
      clearWizard(userId);
      await ctx.editMessageText(`✅ Field "${field.label}" added.`);
      await showMenu(ctx, userId, false);
      break;
    }

    case 'edit':
      await showPickList(ctx, userId, 'e', '✏️ Which field do you want to edit?');
      break;

    case 'rm':
      await showPickList(ctx, userId, 'r', '🗑 Which field do you want to remove?');
      break;

    case 'e': {
      const fields = await getUserFields(userId);
      const field = fields.find((f) => f.key === key);
      if (!field) {
        await showMenu(ctx, userId, true);
        break;
      }

      if (!attr) {
        // Show attribute menu for the picked field
        const kb = new InlineKeyboard()
          .text('Name', `f:e:${key}:name`)
          .text('Unit', `f:e:${key}:unit`)
          .row()
          .text('Range', `f:e:${key}:range`)
          .text('Position', `f:e:${key}:pos`)
          .row()
          .text('« Back', 'f:menu');
        await ctx.editMessageText(`✏️ ${describeField(field)}\n\nWhat do you want to change?`, {
          reply_markup: kb,
        });
        break;
      }

      const prompts: Record<string, { step: WizardStep; prompt: string }> = {
        name: {
          step: 'edit_name',
          prompt: `Send the new name for "${field.label}".\n\nPast data stays attached to this field.`,
        },
        unit: {
          step: 'edit_unit',
          prompt: `Send the new unit for "${field.label}" (e.g. kg, %, cm). Send - for none.`,
        },
        range: {
          step: 'edit_range',
          prompt: `Send the valid range for "${field.label}" as min and max (e.g. 50 150), or - to disable validation.`,
        },
        pos: {
          step: 'edit_position',
          prompt: `Send the new position for "${field.label}" (1-${fields.length}).`,
        },
      };
      const p = prompts[attr];
      if (!p) break;
      sessions.set(userId, { step: p.step, draft: { key } });
      await ctx.editMessageText(`✏️ ${p.prompt}\n\nSend /cancel to stop.`);
      break;
    }

    case 'r': {
      const fields = await getUserFields(userId);
      const field = fields.find((f) => f.key === key);
      if (!field) {
        await showMenu(ctx, userId, true);
        break;
      }
      const kb = new InlineKeyboard()
        .text('🗑 Yes, remove it', `f:rmconfirm:${key}`)
        .row()
        .text('« Back', 'f:menu');
      await ctx.editMessageText(
        `Remove "${field.label}"?\n\nPast measurements keep their data; it will still appear in CSV exports.`,
        { reply_markup: kb }
      );
      break;
    }

    case 'rmconfirm': {
      await removeUserField(userId, key);
      await ctx.editMessageText('✅ Field removed.');
      await showMenu(ctx, userId, false);
      break;
    }

    case 'reset': {
      const kb = new InlineKeyboard()
        .text('↩️ Yes, reset', 'f:resetconfirm')
        .row()
        .text('« Back', 'f:menu');
      await ctx.editMessageText(
        'Reset to the default bioimpedance fields?\n\nYour measurements are kept; only the field configuration changes.',
        { reply_markup: kb }
      );
      break;
    }

    case 'resetconfirm':
      await resetUserFields(userId);
      await ctx.editMessageText('✅ Fields reset to defaults.');
      await showMenu(ctx, userId, false);
      break;

    case 'cancel':
      clearWizard(userId);
      await ctx.editMessageText('❌ Cancelled.');
      await showMenu(ctx, userId, false);
      break;
  }
}

// ---------------------------------------------------------------------------
// Text replies while the wizard is active
// ---------------------------------------------------------------------------

// Parse "min max" or "-" (no validation). Returns undefined on bad input.
function parseRange(text: string): { min: number | null; max: number | null } | undefined {
  if (text.trim() === '-') return { min: null, max: null };
  const numbers = extractNumbers(text);
  if (numbers.length !== 2) return undefined;
  const [a, b] = numbers;
  return a <= b ? { min: a, max: b } : { min: b, max: a };
}

export async function handleWizardText(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  const text = ctx.message?.text?.trim();
  if (!userId || !text) return;

  const state = sessions.get(userId);
  if (!state) return;

  switch (state.step) {
    case 'add_name': {
      const label = sanitize(text, MAX_LABEL_LENGTH);
      if (!label) {
        await ctx.reply('❌ Please send a valid name (letters or numbers).');
        return;
      }
      state.draft.label = label;
      state.step = 'add_unit';
      await ctx.reply('Unit? (e.g. kg, %, cm). Send - for none.');
      break;
    }

    case 'add_unit': {
      state.draft.unit = text === '-' ? null : sanitize(text, MAX_UNIT_LENGTH) || null;
      state.step = 'add_range';
      await ctx.reply('Valid range? Send min and max (e.g. 50 150), or - to skip validation.');
      break;
    }

    case 'add_range': {
      const range = parseRange(text);
      if (range === undefined) {
        await ctx.reply('❌ Send two numbers (e.g. 50 150), or - to skip validation.');
        return;
      }
      state.draft.min_value = range.min;
      state.draft.max_value = range.max;

      const kb = new InlineKeyboard().text('✅ Save', 'f:add_save').text('❌ Cancel', 'f:cancel');
      await ctx.reply(draftPreview(state.draft), { parse_mode: 'Markdown', reply_markup: kb });
      break;
    }

    case 'edit_name': {
      const label = sanitize(text, MAX_LABEL_LENGTH);
      if (!label) {
        await ctx.reply('❌ Please send a valid name (letters or numbers).');
        return;
      }
      await updateUserField(userId, state.draft.key!, { label });
      clearWizard(userId);
      await ctx.reply('✅ Field renamed.');
      await showMenu(ctx, userId, false);
      break;
    }

    case 'edit_unit': {
      const unit = text === '-' ? null : sanitize(text, MAX_UNIT_LENGTH) || null;
      await updateUserField(userId, state.draft.key!, { unit });
      clearWizard(userId);
      await ctx.reply('✅ Unit updated.');
      await showMenu(ctx, userId, false);
      break;
    }

    case 'edit_range': {
      const range = parseRange(text);
      if (range === undefined) {
        await ctx.reply('❌ Send two numbers (e.g. 50 150), or - to disable validation.');
        return;
      }
      await updateUserField(userId, state.draft.key!, {
        min_value: range.min,
        max_value: range.max,
      });
      clearWizard(userId);
      await ctx.reply('✅ Range updated.');
      await showMenu(ctx, userId, false);
      break;
    }

    case 'edit_position': {
      const position = parseInt(text, 10);
      if (isNaN(position) || position < 1) {
        await ctx.reply('❌ Send a position number (e.g. 2).');
        return;
      }
      await moveUserField(userId, state.draft.key!, position);
      clearWizard(userId);
      await ctx.reply('✅ Field moved.');
      await showMenu(ctx, userId, false);
      break;
    }
  }
}
