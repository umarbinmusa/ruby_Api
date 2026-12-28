import { User, PendingReferral } from '../models/index.js';

const CODE = /^[A-Za-z0-9]{1,16}$/;

// Called by the bot when someone opens t.me/<bot>?start=<code>. The payload comes from a Telegram update
// (webhook-secret protected), so it is the trusted source of the referral. Nothing is applied yet: the
// referrer is only attached when the new account is created (see /auth/telegram), never afterwards.
// Returns 'saved' | 'existing' | 'self' | 'invalid'.
export async function recordPendingReferral(tgUser, code) {
  const telegramId = String(tgUser.id);
  if (!CODE.test(code || '')) return 'invalid';
  const existing = await User.findOne({ telegramId }).select('referralCode');
  if (existing) return existing.referralCode === code ? 'self' : 'existing'; // referrals are for new users only
  const referrer = await User.findOne({ referralCode: code, status: 'active' }).select('_id telegramId');
  if (!referrer) return 'invalid';
  if (referrer.telegramId && referrer.telegramId === telegramId) return 'self';
  // The first valid link wins; later links cannot replace it
  await PendingReferral.updateOne({ telegramId }, { $setOnInsert: { code, expiresAt: new Date(Date.now() + 7 * 864e5) } }, { upsert: true });
  return 'saved';
}

// Used while creating a Telegram user: the bot-captured referral is preferred over anything the browser sends
export async function takePendingReferral(telegramId) {
  const p = await PendingReferral.findOneAndDelete({ telegramId: String(telegramId), expiresAt: { $gt: new Date() } });
  return p?.code;
}
