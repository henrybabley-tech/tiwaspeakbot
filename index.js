require('dotenv').config();
const { Telegraf } = require('telegraf');
const fetch = require('node-fetch');

const BOT_TOKEN = process.env.BOT_TOKEN;
const LANGUAGETOOL_URL = process.env.LANGUAGETOOL_URL || 'https://api.languagetool.org/v2/check';

if (!BOT_TOKEN) {
  console.error('Missing BOT_TOKEN environment variable. Set it in .env or Railway variables.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

// Per-chat language preference (in-memory; resets on restart)
const userLang = new Map();

const SUPPORTED_LANGS = {
  en: 'en-US',
  'en-us': 'en-US',
  'en-gb': 'en-GB',
  fr: 'fr',
  de: 'de-DE',
  es: 'es',
  pt: 'pt-PT',
  it: 'it',
  nl: 'nl',
  pl: 'pl-PL',
  ru: 'ru-RU',
  auto: 'auto'
};

bot.start((ctx) => {
  ctx.reply(
    "Hi! I'm TiwaSpeak — send me any text and I'll check its grammar, spelling, and style.\n\n" +
    "Commands:\n" +
    "/lang <code> — set language (e.g. /lang en, /lang fr, /lang de, /lang auto)\n" +
    "/help — show this message again\n\n" +
    "Default language: auto-detect"
  );
});

bot.help((ctx) => {
  ctx.reply(
    "Just send me a sentence or paragraph and I'll return corrections.\n\n" +
    "Use /lang <code> to set a language:\n" +
    "en, en-gb, fr, de, es, pt, it, nl, pl, ru, auto\n\n" +
    "Example: /lang fr"
  );
});

bot.command('lang', (ctx) => {
  const arg = ctx.message.text.split(' ')[1];
  if (!arg) {
    const current = userLang.get(ctx.chat.id) || 'auto';
    return ctx.reply(`Current language: ${current}\n\nUsage: /lang <code>\nSupported: ${Object.keys(SUPPORTED_LANGS).join(', ')}`);
  }
  const key = arg.toLowerCase();
  if (!SUPPORTED_LANGS[key]) {
    return ctx.reply(`Unknown language code "${arg}".\nSupported: ${Object.keys(SUPPORTED_LANGS).join(', ')}`);
  }
  userLang.set(ctx.chat.id, key);
  ctx.reply(`Language set to: ${key}`);
});

bot.on('text', async (ctx) => {
  const text = ctx.message.text;
  if (text.startsWith('/')) return; // ignore unhandled commands

  if (text.trim().length < 2) {
    return ctx.reply('Send me a bit more text to check.');
  }

  const langKey = userLang.get(ctx.chat.id) || 'auto';
  const langCode = SUPPORTED_LANGS[langKey] || 'auto';

  try {
    await ctx.sendChatAction('typing');
    const result = await checkText(text, langCode);
    const reply = formatResult(text, result);
    ctx.reply(reply, { parse_mode: 'Markdown' });
  } catch (err) {
    console.error('LanguageTool error:', err);
    ctx.reply('Sorry, something went wrong while checking your text. Please try again in a moment.');
  }
});

async function checkText(text, language) {
  const params = new URLSearchParams();
  params.append('text', text);
  params.append('language', language);

  const res = await fetch(LANGUAGETOOL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params
  });

  if (!res.ok) {
    throw new Error(`LanguageTool API responded with status ${res.status}`);
  }

  return res.json();
}

function formatResult(originalText, result) {
  const matches = result.matches || [];

  if (matches.length === 0) {
    return '✅ No issues found. Looks good!';
  }

  const lines = [`Found ${matches.length} issue${matches.length > 1 ? 's' : ''}:\n`];

  matches.slice(0, 10).forEach((match, i) => {
    const context = match.context ? match.context.text : '';
    const suggestion = match.replacements && match.replacements.length > 0
      ? match.replacements.slice(0, 3).map(r => r.value).join(', ')
      : 'no suggestion';

    lines.push(`${i + 1}. *${match.message}*`);
    if (context) lines.push(`   _"${escapeMd(context)}"_`);
    lines.push(`   → Suggestion: ${escapeMd(suggestion)}\n`);
  });

  if (matches.length > 10) {
    lines.push(`...and ${matches.length - 10} more issue(s).`);
  }

  return lines.join('\n');
}

function escapeMd(str) {
  return String(str).replace(/([_*`\[\]])/g, '\\$1');
}

bot.catch((err, ctx) => {
  console.error(`Bot error for ${ctx.updateType}:`, err);
});

bot.launch().then(() => {
  console.log('TiwaSpeak bot is running (polling mode)...');
});

// Graceful shutdown
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
