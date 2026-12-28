import { User, MiningSession, Task, TaskCompletion, LinkCode, getSettings } from '../models/index.js';
import { sendTelegram, esc, getBotUsername, appBase, openAppButton } from './telegramApi.js';
import { hashCode, linkTelegram } from '../services/telegramLink.js';
import { recordPendingReferral } from '../services/referral.js';

const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const reply = (m, text, extra) => sendTelegram(m.chat.id, text, extra);

async function userFor(m) {
  const u = await User.findOne({ telegramId: String(m.from.id) });
  if (!u) {
    await reply(m, 'Your Telegram is not connected to a RUBY account yet.\nOpen the app and log in to connect it, or use <b>Connect Telegram</b> on the website Wallet page.', openAppButton());
    return null;
  }
  if (u.status !== 'active') { await reply(m, 'This account is not active.'); return null; }
  return u;
}

// Failed /link attempts are limited per Telegram user (5 per 10 minutes)
const fails = new Map();
const tooMany = (id) => { const f = fails.get(id); return f && f.reset > Date.now() && f.n >= 5; };
const fail = (id) => { const f = fails.get(id); fails.set(id, f && f.reset > Date.now() ? { ...f, n: f.n + 1 } : { n: 1, reset: Date.now() + 600_000 }); };

async function linkWithCode(m, code) {
  const id = String(m.from.id);
  if (tooMany(id)) return reply(m, 'Too many attempts. Please wait a few minutes and try again.');
  if (!/^[A-Za-z0-9]{10}$/.test(code)) { fail(id); return reply(m, 'That code is not valid. Create a new one from the Wallet page on the website.'); }
  const rec = await LinkCode.findOneAndDelete({ codeHash: hashCode(code), expiresAt: { $gt: new Date() } }); // single use
  if (!rec) { fail(id); return reply(m, 'That code is invalid or has expired. Create a new one from the Wallet page on the website.'); }
  const result = await linkTelegram(rec.user, m.from);
  const msg = {
    linked: '✅ <b>Telegram connected.</b> Your balance, mining history and referrals are unchanged. Send /balance to check.',
    already: '✅ This Telegram is already connected to your account.',
    taken: 'This Telegram account is already linked to a different RUBY account.',
    has_other: 'That RUBY account is already linked to a different Telegram account.',
  }[result];
  return reply(m, msg, result === 'linked' || result === 'already' ? openAppButton() : {});
}

const commands = {
  async start(m, arg) {
    await User.updateOne({ telegramId: String(m.from.id) }, { telegramBlocked: false });
    if (/^link_/i.test(arg)) return linkWithCode(m, arg.slice(5));
    const ref = arg.replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
    const status = ref ? await recordPendingReferral(m.from, ref) : null;
    const note = {
      saved: "\n🎁 You were invited by a friend. Open the app to join through their link.",
      existing: "\nYou already have a RUBY account, so referral links can't be applied.",
      self: "\nYou can't use your own referral link.",
    }[status] || '';
    await reply(m, `Welcome to <b>RUBY</b> – Mine. Earn. Grow.${note}\nTap the button below to open the app. Send /help to see all commands.`, openAppButton(status === 'saved' ? `/?ref=${ref}` : ''));
  },

  async link(m, arg) { return linkWithCode(m, arg); },

  async balance(m) {
    const u = await userFor(m); if (!u) return;
    await reply(m, `💰 <b>Balance:</b> ${fmt(u.balance)} RUBY\n📈 Total earned: ${fmt(u.totalEarned)}\n👥 Referrals: ${u.referralCount}`, openAppButton('/wallet'));
  },

  async mine(m) {
    const u = await userFor(m); if (!u) return;
    const now = new Date();
    const s = await MiningSession.findOne({ user: u._id, status: 'active' });
    if (s && s.endsAt <= now) return reply(m, `✅ Your session is complete.\nOpen the app to claim <b>${fmt(s.reward)} RUBY</b>.`, openAppButton('/mining'));
    if (s) {
      const mins = Math.ceil((s.endsAt - now) / 60000);
      return reply(m, `⏳ <b>Mining in progress</b>\nTime left: ${Math.floor(mins / 60)}h ${mins % 60}m\nReward: ${fmt(s.reward)} RUBY`, openAppButton('/mining'));
    }
    // Same formula as POST /api/mining/start
    const st = await getSettings();
    try {
      const ns = await MiningSession.create({ user: u._id, endsAt: new Date(Date.now() + st.sessionHours * 3600e3), reward: st.sessionHours * st.miningRatePerHour });
      await reply(m, `⛏ <b>Mining started!</b>\nCome back in ${st.sessionHours} hour(s) to claim <b>${fmt(ns.reward)} RUBY</b>. I'll message you when it's done.`, openAppButton('/mining'));
    } catch (e) {
      if (e.code === 11000) return reply(m, 'A mining session is already running.', openAppButton('/mining'));
      throw e;
    }
  },

  async referral(m) {
    const u = await userFor(m); if (!u) return;
    const bot = await getBotUsername();
    const st = await getSettings();
    const lines = [`👥 <b>Your referrals:</b> ${u.referralCount}`, `Earn ${fmt(st.referralReward)} RUBY when a friend you invite completes their first mining claim.`, ''];
    if (bot) lines.push(`Your invite link:\nhttps://t.me/${bot}?start=${u.referralCode}`);
    await reply(m, lines.join('\n'), openAppButton('/referrals'));
  },

  async tasks(m) {
    const u = await userFor(m); if (!u) return;
    const [list, done] = await Promise.all([Task.find({ active: true }).limit(15), TaskCompletion.find({ user: u._id, completed: true }).select('task')]);
    const doneSet = new Set(done.map((d) => String(d.task)));
    if (!list.length) return reply(m, 'No tasks available right now. Check back soon.');
    await reply(m, '📋 <b>Tasks</b>\n' + list.map((t) => `${doneSet.has(String(t._id)) ? '✅' : '▫️'} ${esc(t.title)} – +${fmt(t.reward)} RUBY`).join('\n'), openAppButton('/tasks'));
  },

  async leaderboard(m) {
    const u = await userFor(m); if (!u) return;
    const top = await User.find({ status: 'active' }).sort({ totalEarned: -1 }).limit(10).select('username firstName totalEarned');
    const rank = (await User.countDocuments({ status: 'active', totalEarned: { $gt: u.totalEarned } })) + 1;
    const medals = ['🥇', '🥈', '🥉'];
    await reply(m, '🏆 <b>Top miners</b>\n' + top.map((t, i) => `${medals[i] || `${i + 1}.`} ${esc(t.username || t.firstName || 'Miner')} – ${fmt(t.totalEarned)}`).join('\n') + `\n\nYour rank: <b>#${rank}</b>`, openAppButton('/leaderboard'));
  },

  async help(m) {
    await reply(m, '<b>RUBY commands</b>\n/balance – your RUBY balance\n/mine – start or check mining\n/referral – your invite links\n/tasks – available tasks\n/leaderboard – top miners\n/link CODE – connect your website account\n/help – this message', openAppButton());
  },
};

async function onMyChatMember(ev) {
  if (ev.chat?.type !== 'private') return;
  const status = ev.new_chat_member?.status;
  if (status === 'kicked') await User.updateOne({ telegramId: String(ev.from.id) }, { telegramBlocked: true });
  if (status === 'member') await User.updateOne({ telegramId: String(ev.from.id) }, { telegramBlocked: false });
}

export async function handleUpdate(update) {
  if (update?.my_chat_member) return onMyChatMember(update.my_chat_member);
  const m = update?.message;
  if (!m?.text || !m.from || m.chat?.type !== 'private') return;
  const match = m.text.match(/^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
  const handler = match && commands[match[1].toLowerCase()];
  if (!handler) return;
  try { await handler(m, (match[2] || '').trim()); }
  catch (e) { console.error(`Bot command /${match[1]} failed:`, e.message); await reply(m, 'Something went wrong. Please try again in a moment.'); }
}
