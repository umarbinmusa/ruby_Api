import { User } from '../models/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The bot token only ever lives in this process's environment.
export async function tgCall(method, body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not set' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
    });
    return await res.json();
  } catch (e) { return { ok: false, description: e.message }; }
}

export async function sendTelegram(chatId, text, extra = {}) {
  const payload = { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra };
  let data = await tgCall('sendMessage', payload);
  if (!data.ok && data.error_code === 429) { // Telegram flood control: wait and retry once
    await sleep(((data.parameters && data.parameters.retry_after) || 1) * 1000 + 200);
    data = await tgCall('sendMessage', payload);
  }
  if (!data.ok && data.error_code === 403) { // user blocked the bot: stop messaging them
    User.updateOne({ telegramId: String(chatId) }, { telegramBlocked: true }).catch(() => {});
  }
  if (!data.ok) console.error('Telegram send failed:', data.error_code, data.description);
  return data;
}

let cachedUsername = process.env.TELEGRAM_BOT_USERNAME || '';
export async function getBotUsername() {
  if (cachedUsername) return cachedUsername.replace(/^@/, '');
  const me = await tgCall('getMe');
  if (me.ok) cachedUsername = me.result.username;
  return cachedUsername;
}

export const appBase = () => (process.env.MINIAPP_URL || '').replace(/\/$/, '');
export const openAppButton = (path = '') =>
  appBase() ? { reply_markup: { inline_keyboard: [[{ text: 'Open RUBY', web_app: { url: appBase() + path } }]] } } : {};
