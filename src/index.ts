import { Bot } from 'grammy';
import { config } from './config';
import { initDatabase, closeDatabase, deletePendingConfirmation } from './db';
import { handleMessage } from './handlers/message';
import { handleExport, handleHistory, getExportHelp } from './handlers/export';
import { getFormatHelp } from './utils/parse';

// Create bot instance
const bot = new Bot(config.telegramToken);

// Help message
const HELP_MESSAGE = `🏋️ *Bot de Bioimpedancia*

Registra tus mediciones de báscula de forma sencilla.

${getFormatHelp()}

*Comandos disponibles:*
• /start - Muestra este mensaje
• /help - Muestra ayuda
• /history - Últimas 5 mediciones
• /export - Exporta datos a CSV
• /cancel - Cancela operación pendiente

${getExportHelp()}`;

// Command handlers
bot.command('start', async (ctx) => {
  await ctx.reply(HELP_MESSAGE, { parse_mode: 'Markdown' });
});

bot.command('help', async (ctx) => {
  await ctx.reply(HELP_MESSAGE, { parse_mode: 'Markdown' });
});

bot.command('export', handleExport);

bot.command('history', handleHistory);

bot.command('cancel', async (ctx) => {
  const userId = ctx.from?.id;
  if (userId) {
    await deletePendingConfirmation(userId);
    await ctx.reply('✅ Operación cancelada.');
  }
});

// Message handler (for measurement data)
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
