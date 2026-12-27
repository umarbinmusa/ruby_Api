import { User, MiningSession } from '../models/index.js';
import { sendTelegram, esc, openAppButton } from '../bot/telegramApi.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

// Sends a Telegram message to a linked user. Never throws.
export async function notifyUser(userId, text, extra = openAppButton()) {
  try {
    const u = await User.findById(userId).select('telegramId telegramBlocked');
    if (!u?.telegramId || u.telegramBlocked) return false;
    return !!(await sendTelegram(u.telegramId, text, extra))?.ok;
  } catch (e) { console.error('notifyUser failed:', e.message); return false; }
}

// Called from credit(). Only referral rewards and admin account changes are pushed;
// mining, tap, daily and task rewards happen while the user is already in the app.
export function notifyReward(userId, type, amount, meta = {}) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  let text;
  if (type === 'referral') text = `🎉 <b>Referral reward</b>\nYou earned <b>+${fmt(amount)} RUBY</b> because a friend you invited completed their first mining claim.`;
  else if (type === 'adjustment') text = `ℹ️ <b>Account update</b>\nYour RUBY balance was adjusted by <b>${amount > 0 ? '+' : ''}${fmt(amount)}</b>.${meta.reason ? `\nReason: ${esc(meta.reason)}` : ''}`;
  else if (type === 'refund') text = `↩️ <b>Withdrawal request declined</b>\n<b>${fmt(amount)} RUBY</b> was returned to your balance.`;
  else return;
  notifyUser(userId, text);
}

export function notifyNewReferral(referrerId, name) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  notifyUser(referrerId, `👥 <b>${esc(name || 'A new miner')}</b> joined RUBY with your referral link.\nYou'll earn a reward when they complete their first mining claim.`);
}

// ---- Mining-complete notifications (checked every minute; each session is marked first so it is sent once) ----
async function notifyFinishedSessions() {
  const due = await MiningSession.find({ status: 'active', endsAt: { $lte: new Date() }, notified: { $ne: true } })
    .sort({ endsAt: 1 }).limit(200).select('_id user reward');
  for (const s of due) {
    const mark = await MiningSession.findOneAndUpdate({ _id: s._id, notified: { $ne: true } }, { notified: true });
    if (!mark) continue; // another instance already took it
    await notifyUser(s.user, `⛏ <b>Mining complete!</b>\nYour session earned <b>${fmt(s.reward)} RUBY</b>. Open the app to claim it.`);
    await sleep(50);
  }
}

export function startNotifier() {
  if (!process.env.TELEGRAM_BOT_TOKEN) return console.log('Telegram notifications off (TELEGRAM_BOT_TOKEN not set)');
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await notifyFinishedSessions(); } catch (e) { console.error('Notifier error:', e.message); } finally { busy = false; }
  };
  setInterval(tick, 60_000).unref();
  setTimeout(tick, 10_000).unref();
}

// ---- Announcement broadcast (about 25 messages per second, under Telegram's limit) ----
let running = false;
export const isBroadcasting = () => running;
export async function broadcast(text) {
  running = true;
  let sent = 0, failed = 0;
  try {
    const cursor = User.find({ telegramId: { $exists: true, $ne: null }, telegramBlocked: { $ne: true }, status: 'active' }).select('telegramId').cursor();
    for await (const u of cursor) {
      (await sendTelegram(u.telegramId, text, openAppButton()))?.ok ? sent++ : failed++;
      await sleep(40);
    }
  } finally { running = false; }
  return { sent, failed };
}
