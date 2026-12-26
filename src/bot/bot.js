const api = (method, body) => fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function handleUpdate(update) {
  const m = update?.message;
  if (!m?.text?.startsWith('/start')) return;
  const ref = (m.text.split(' ')[1] || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const url = `${process.env.MINIAPP_URL}/tg${ref ? `?ref=${ref}` : ''}`;
  await api('sendMessage', { chat_id: m.chat.id, text: 'Welcome to RUBY. Mine. Earn. Grow.', reply_markup: { inline_keyboard: [[{ text: 'Open RUBY', web_app: { url } }]] } });
}
// Register once: https://api.telegram.org/bot<TOKEN>/setWebhook?url=<API_URL>/api/bot/webhook/<TELEGRAM_WEBHOOK_SECRET>
