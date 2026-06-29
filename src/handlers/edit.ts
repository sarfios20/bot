import { Context, InlineKeyboard } from 'grammy';
import { FieldDef } from '../config';
import {
  countMeasurements,
  deleteMeasurement,
  getMeasurementById,
  getMeasurementMonths,
  getUserFields,
  listMeasurementsPage,
  MeasurementRow,
  updateMeasurementData,
} from '../db';
import { getFormatHelp, parseValues, validateValues } from '../utils/parse';

// ---------------------------------------------------------------------------
// Edit sessions (in-memory; lost on restart, which is fine for throwaway state)
//
// A session exists while the user is looking at one specific entry and is
// expected to type the corrected values. `back` is the callback token of the
// list view we should return to afterwards (e.g. "r:0" or "l:2026-06:8").
// `pending` holds out-of-range values awaiting an explicit "save anyway".
// ---------------------------------------------------------------------------

interface EditSession {
  id: number;
  back: string;
  pending?: Record<string, number>;
}

const sessions = new Map<number, EditSession>();

export function hasEditSession(userId: number): boolean {
  return sessions.has(userId);
}

export function clearEditSession(userId: number): void {
  sessions.delete(userId);
}

const PAGE = 8; // entries per page
const MONTHS_PAGE = 8; // months per page

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmtDateTime(ts?: Date): string {
  if (!ts) return '?';
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Short label for an entry button: "26/06 09:05 · 82.5kg 24%"
function entryButtonLabel(m: MeasurementRow, fields: FieldDef[]): string {
  const date = m.ts
    ? new Date(m.ts).toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '?';
  const summary = fields
    .slice(0, 2)
    .filter((f) => m.data[f.key] !== undefined)
    .map((f) => `${m.data[f.key]}${f.unit ?? ''}`)
    .join(' ');
  return `${date} · ${summary}`.slice(0, 60);
}

// Bullet list of every value, in field order, for the entry detail view.
function currentValues(m: MeasurementRow, fields: FieldDef[]): string {
  const lines = fields
    .filter((f) => m.data[f.key] !== undefined)
    .map((f) => `• ${f.label}: ${m.data[f.key]}${f.unit ? ' ' + f.unit : ''}`);
  return lines.join('\n');
}

// Compact reminder of the order to type values in: "Order: Weight, Body fat, ..."
function orderHint(fields: FieldDef[]): string {
  return `Order: ${fields.map((f) => f.label).join(', ')}`;
}

// Convert "2026-06" into the [since, until) UTC window for that month.
function monthWindow(ym: string): { since: Date; until: Date } {
  const [y, m] = ym.split('-').map(Number);
  return {
    since: new Date(Date.UTC(y, m - 1, 1)),
    until: new Date(Date.UTC(y, m, 1)),
  };
}

// ---------------------------------------------------------------------------
// List views. Each returns { text, keyboard } so the caller can reply or edit.
// ---------------------------------------------------------------------------

async function renderRecent(
  userId: number,
  offset: number
): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const [total, fields] = await Promise.all([
    countMeasurements(userId),
    getUserFields(userId),
  ]);
  const rows = await listMeasurementsPage(userId, { limit: PAGE, offset });

  const kb = new InlineKeyboard();
  for (const m of rows) {
    kb.text(entryButtonLabel(m, fields), `m:o:${m.id}:r:${offset}`).row();
  }
  addNavRow(kb, {
    prev: offset > 0 ? `m:r:${offset - PAGE}` : null,
    next: offset + PAGE < total ? `m:r:${offset + PAGE}` : null,
    jump: total > PAGE ? 'm:p:0' : null,
  });

  let text: string;
  if (total === 0) {
    text = "📭 You don't have any measurements yet.";
  } else {
    const from = offset + 1;
    const to = Math.min(offset + rows.length, total);
    text = `✏️ *Edit measurements* · most recent\n\nShowing ${from}-${to} of ${total}. Tap an entry to edit or delete it.`;
  }
  return { text, keyboard: kb };
}

async function renderMonthPicker(
  userId: number,
  offset: number
): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const months = await getMeasurementMonths(userId);
  const page = months.slice(offset, offset + MONTHS_PAGE);

  const kb = new InlineKeyboard();
  page.forEach((mo, i) => {
    const ym = `${mo.year}-${String(mo.month).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[mo.month - 1]} ${mo.year} · ${mo.count}`;
    kb.text(label, `m:l:${ym}:0`);
    if (i % 2 === 1) kb.row();
  });
  if (page.length % 2 === 1) kb.row();

  addNavRow(kb, {
    prev: offset > 0 ? `m:p:${offset - MONTHS_PAGE}` : null,
    next: offset + MONTHS_PAGE < months.length ? `m:p:${offset + MONTHS_PAGE}` : null,
    jump: null,
  });
  kb.text('« Back to recent', 'm:r:0');

  return { text: '📅 *Jump to a month*\n\nPick a month to browse its entries.', keyboard: kb };
}

async function renderMonthList(
  userId: number,
  ym: string,
  offset: number
): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const { since, until } = monthWindow(ym);
  const [total, fields] = await Promise.all([
    countMeasurements(userId, since, until),
    getUserFields(userId),
  ]);
  const rows = await listMeasurementsPage(userId, { limit: PAGE, offset, since, until });

  const kb = new InlineKeyboard();
  for (const m of rows) {
    kb.text(entryButtonLabel(m, fields), `m:o:${m.id}:l:${ym}:${offset}`).row();
  }
  addNavRow(kb, {
    prev: offset > 0 ? `m:l:${ym}:${offset - PAGE}` : null,
    next: offset + PAGE < total ? `m:l:${ym}:${offset + PAGE}` : null,
    jump: 'm:p:0',
  });
  kb.text('« Back to recent', 'm:r:0');

  const [y, m] = ym.split('-').map(Number);
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + rows.length, total);
  const text = `📅 *${MONTH_NAMES[m - 1]} ${y}* · ${total} entr${total === 1 ? 'y' : 'ies'}\n\nShowing ${from}-${to}. Tap an entry to edit or delete it.`;
  return { text, keyboard: kb };
}

// Build message options, attaching the keyboard only when it has buttons
// (Telegram rejects an empty inline keyboard).
function viewOpts(keyboard: InlineKeyboard) {
  const opts: { parse_mode: 'Markdown'; reply_markup?: InlineKeyboard } = {
    parse_mode: 'Markdown',
  };
  if (keyboard.inline_keyboard.length > 0) opts.reply_markup = keyboard;
  return opts;
}

// Shared prev / jump / next row.
function addNavRow(
  kb: InlineKeyboard,
  opts: { prev: string | null; next: string | null; jump: string | null }
): void {
  let added = false;
  if (opts.prev) {
    kb.text('◀', opts.prev);
    added = true;
  }
  if (opts.jump) {
    kb.text('📅 Jump to month', opts.jump);
    added = true;
  }
  if (opts.next) {
    kb.text('▶', opts.next);
    added = true;
  }
  if (added) kb.row();
}

// Re-render the list named by a back token ("r:0" or "l:2026-06:8").
async function renderBack(
  userId: number,
  back: string
): Promise<{ text: string; keyboard: InlineKeyboard }> {
  const parts = back.split(':');
  if (parts[0] === 'l') {
    return renderMonthList(userId, parts[1], parseInt(parts[2], 10) || 0);
  }
  return renderRecent(userId, parseInt(parts[1], 10) || 0);
}

// ---------------------------------------------------------------------------
// /edit command
// ---------------------------------------------------------------------------

export async function handleEditCommand(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;
  clearEditSession(userId);
  const { text, keyboard } = await renderRecent(userId, 0);
  await ctx.reply(text, viewOpts(keyboard));
}

// ---------------------------------------------------------------------------
// Button presses (callback data starting with "m:")
// ---------------------------------------------------------------------------

export async function handleEditCallback(ctx: Context): Promise<void> {
  const data = ctx.callbackQuery?.data;
  const userId = ctx.from?.id;
  if (!data || !userId || !data.startsWith('m:')) return;

  await ctx.answerCallbackQuery();
  const parts = data.split(':');
  const action = parts[1];

  switch (action) {
    case 'r': {
      // Recent list, page offset = parts[2]
      clearEditSession(userId);
      const { text, keyboard } = await renderRecent(userId, parseInt(parts[2], 10) || 0);
      await ctx.editMessageText(text, viewOpts(keyboard));
      break;
    }

    case 'p': {
      // Month picker, page offset = parts[2]
      clearEditSession(userId);
      const { text, keyboard } = await renderMonthPicker(userId, parseInt(parts[2], 10) || 0);
      await ctx.editMessageText(text, viewOpts(keyboard));
      break;
    }

    case 'l': {
      // Month list: ym = parts[2], offset = parts[3]
      clearEditSession(userId);
      const { text, keyboard } = await renderMonthList(userId, parts[2], parseInt(parts[3], 10) || 0);
      await ctx.editMessageText(text, viewOpts(keyboard));
      break;
    }

    case 'o': {
      // Open one entry: id = parts[2], back = parts[3..]
      const id = parseInt(parts[2], 10);
      const back = parts.slice(3).join(':');
      await openEntry(ctx, userId, id, back);
      break;
    }

    case 'd': {
      // Ask to confirm delete: id = parts[2], back = parts[3..]
      const id = parseInt(parts[2], 10);
      const back = parts.slice(3).join(':');
      const m = await getMeasurementById(userId, id);
      if (!m) {
        await backToList(ctx, userId, back, true);
        break;
      }
      const kb = new InlineKeyboard()
        .text('🗑 Yes, delete it', `m:dok:${id}:${back}`)
        .row()
        .text('« Back', `m:o:${id}:${back}`);
      await ctx.editMessageText(
        `🗑 Delete the measurement of *${fmtDateTime(m.ts)}*?\n\nThis cannot be undone.`,
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      break;
    }

    case 'dok': {
      // Confirmed delete: id = parts[2], back = parts[3..]
      const id = parseInt(parts[2], 10);
      const back = parts.slice(3).join(':');
      clearEditSession(userId);
      await deleteMeasurement(userId, id);
      const { text, keyboard } = await renderBack(userId, back);
      await ctx.editMessageText(`✅ Entry deleted.\n\n${text}`, viewOpts(keyboard));
      break;
    }

    case 'save': {
      // Save out-of-range values the user confirmed: id = parts[2]
      const session = sessions.get(userId);
      if (!session || !session.pending || session.id !== parseInt(parts[2], 10)) {
        await ctx.editMessageText('This edit is no longer active. Send /edit to start again.');
        break;
      }
      const back = session.back;
      const fields = await getUserFields(userId);
      await updateMeasurementData(userId, session.id, session.pending);
      const saved = session.pending;
      clearEditSession(userId);
      await ctx.editMessageText('✅ Entry updated.');
      await ctx.reply(`📊 *New values:*\n${valueLines(saved, fields)}`, { parse_mode: 'Markdown' });
      await backToList(ctx, userId, back, false);
      break;
    }

    case 'x': {
      // Cancel editing this entry, return to its list
      const session = sessions.get(userId);
      const back = session?.back ?? 'r:0';
      clearEditSession(userId);
      await backToList(ctx, userId, back, false);
      break;
    }
  }
}

async function openEntry(ctx: Context, userId: number, id: number, back: string): Promise<void> {
  const m = await getMeasurementById(userId, id);
  if (!m) {
    await backToList(ctx, userId, back, true);
    return;
  }
  const fields = await getUserFields(userId);
  sessions.set(userId, { id, back });

  const kb = new InlineKeyboard()
    .text('🗑 Delete entry', `m:d:${id}:${back}`)
    .text('« Back', `m:${back}`);

  await ctx.editMessageText(
    `✏️ *Editing the measurement of ${fmtDateTime(m.ts)}*\n\n` +
      `Current values:\n${currentValues(m, fields)}\n\n` +
      `Send the corrected values in one line, in this order:\n_${orderHint(fields)}_`,
    { parse_mode: 'Markdown', reply_markup: kb }
  );
}

// Re-show a list view after an action. `edited` toggles editMessage vs reply.
async function backToList(
  ctx: Context,
  userId: number,
  back: string,
  edited: boolean
): Promise<void> {
  const { text, keyboard } = await renderBack(userId, back);
  if (edited) {
    await ctx.editMessageText(text, viewOpts(keyboard));
  } else {
    await ctx.reply(text, viewOpts(keyboard));
  }
}

function valueLines(values: Record<string, number>, fields: FieldDef[]): string {
  return fields
    .filter((f) => values[f.key] !== undefined)
    .map((f) => `• ${f.label}: ${values[f.key]}${f.unit ? ' ' + f.unit : ''}`)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Typed corrected values while an edit session is active
// ---------------------------------------------------------------------------

export async function handleEditText(ctx: Context): Promise<void> {
  const userId = ctx.from?.id;
  const text = ctx.message?.text;
  if (!userId || !text) return;

  const session = sessions.get(userId);
  if (!session) return;

  const fields = await getUserFields(userId);
  const values = parseValues(text, fields);

  if (!values) {
    await ctx.reply(
      `❌ I couldn't read ${fields.length} value(s) from that.\n\n${getFormatHelp(fields)}\n\nSend /cancel to stop editing.`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  const warnings = validateValues(values, fields);
  if (warnings.length > 0) {
    session.pending = values;
    const kb = new InlineKeyboard()
      .text('✅ Save anyway', `m:save:${session.id}`)
      .text('❌ Cancel', 'm:x');
    await ctx.reply(
      `⚠️ *Some values look out of range:*\n\n${warnings.join('\n')}\n\n${valueLines(values, fields)}`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
    return;
  }

  const back = session.back;
  await updateMeasurementData(userId, session.id, values);
  clearEditSession(userId);
  await ctx.reply(`✅ *Entry updated.*\n\n${valueLines(values, fields)}`, { parse_mode: 'Markdown' });
  await backToList(ctx, userId, back, false);
}
