import { Bot, Context } from 'grammy';
import { config } from './config';
import { closeDatabase, deletePendingConfirmation, getUserFields, initDatabase } from './db';
import { getExportHelp, handleExport, handleHistory } from './handlers/export';
import { clearEditSession, handleEditCallback, handleEditCommand } from './handlers/edit';
import { clearWizard, handleFieldsCallback, handleFieldsCommand } from './handlers/fields';
import { handleMessage } from './handlers/message';
import { getFormatHelp } from './utils/parse';

// Create bot instance
const bot = new Bot(config.telegramToken);

// Help message (built per user, since fields are configurable)
async function buildHelp(userId: number): Promise<string> {
  const fields = await getUserFields(userId);
  return `🏋️ *Measurement Tracker Bot*

Record your scale (or any other) measurements with a single message.

${getFormatHelp(fields)}

*Available commands:*
• /start - Show this message
• /help - Show help
• /fields - Configure your fields
• /history - Last 5 measurements
• /edit - Edit or delete an entry
• /export - Export data as CSV
• /cancel - Cancel pending operation

${getExportHelp()}`;
}

async function sendHelp(ctx: Context): Promise<void> {
  if (!ctx.from) return;
  await ctx.reply(await buildHelp(ctx.from.id), { parse_mode: 'Markdown' });
}

// Command handlers
bot.command('start', sendHelp);

bot.command('help', sendHelp);

bot.command('fields', handleFieldsCommand);

bot.command('edit', handleEditCommand);

bot.command('export', handleExport);

bot.command('history', handleHistory);

bot.command('cancel', async (ctx) => {
  const userId = ctx.from?.id;
  if (userId) {
    clearWizard(userId);
    clearEditSession(userId);
    await deletePendingConfirmation(userId);
    await ctx.reply('✅ Operation cancelled.');
  }
});

// Inline keyboard buttons: "m:" = entry editor, "f:" = field wizard
bot.on('callback_query:data', async (ctx) => {
  if (ctx.callbackQuery.data?.startsWith('m:')) {
    await handleEditCallback(ctx);
  } else {
    await handleFieldsCallback(ctx);
  }
});

// Message handler (measurement data and wizard replies)
bot.on('message:text', handleMessage);

// Error handler
bot.catch((err) => {
  console.error('Bot error:', err);
});

// Graceful shutdown
async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  bot.stop();
  await closeDatabase();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Start bot
async function main(): Promise<void> {
  try {
    console.log('Initializing database...');
    await initDatabase();

    console.log('Starting bot...');
    await bot.api.setMyCommands([
      { command: 'start', description: 'Show instructions' },
      { command: 'help', description: 'Show help' },
      { command: 'fields', description: 'Configure your fields' },
      { command: 'history', description: 'Last 5 measurements' },
      { command: 'edit', description: 'Edit or delete an entry' },
      { command: 'export', description: 'Export data as CSV' },
      { command: 'cancel', description: 'Cancel pending operation' },
    ]);

    await bot.start({
      onStart: (botInfo) => {
        console.log(`✅ Bot @${botInfo.username} is running!`);
      },
    });
  } catch (error) {
    console.error('Failed to start bot:', error);
    process.exit(1);
  }
}

main();
