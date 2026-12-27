// Run once after deploying:  npm run telegram:setup
// Registers the webhook and the command list. Does not touch your menu button.
import 'dotenv/config';

const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, API_PUBLIC_URL: apiUrl } = process.env;
if (!token || !secret || !apiUrl) { console.error('Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and API_PUBLIC_URL first.'); process.exit(1); }

const call = async (method, body) => (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })).json();

const hook = await call('setWebhook', { url: `${apiUrl.replace(/\/$/, '')}/api/bot/webhook/${secret}`, allowed_updates: ['message', 'my_chat_member'] });
console.log('setWebhook:', hook.ok ? 'ok' : hook.description);
const cmds = await call('setMyCommands', { commands: [
  { command: 'start', description: 'Open RUBY' }, { command: 'balance', description: 'Your RUBY balance' },
  { command: 'mine', description: 'Start or check mining' }, { command: 'referral', description: 'Your invite links' },
  { command: 'tasks', description: 'Available tasks' }, { command: 'leaderboard', description: 'Top miners' },
  { command: 'link', description: 'Connect your website account' }, { command: 'help', description: 'All commands' },
] });
console.log('setMyCommands:', cmds.ok ? 'ok' : cmds.description);
const info = await call('getWebhookInfo');
console.log('webhook url set:', !!info.result?.url, '| pending updates:', info.result?.pending_update_count, '| last error:', info.result?.last_error_message || 'none');
