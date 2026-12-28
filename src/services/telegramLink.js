import crypto from 'crypto';
import { User, LinkCode, Transaction, MiningSession } from '../models/index.js';

export const hashCode = (c) => crypto.createHash('sha256').update(String(c).trim().toUpperCase()).digest('hex');

// One-time code for a logged-in website user; valid 10 minutes, stored hashed.
export async function createLinkCode(userId) {
  await LinkCode.deleteMany({ user: userId });
  const code = crypto.randomBytes(5).toString('hex').toUpperCase();
  await LinkCode.create({ user: userId, codeHash: hashCode(code), expiresAt: new Date(Date.now() + 10 * 60_000) });
  return code;
}

// Attaches a VERIFIED Telegram identity to an existing account. Existing data is never touched.
// Returns 'linked' | 'already' | 'taken' (Telegram belongs to another account) | 'has_other' (account has another Telegram).
export async function linkTelegram(userId, tg) {
  const telegramId = String(tg.id);
  const owner = await User.findOne({ telegramId });
  if (owner && String(owner._id) === String(userId)) return 'already';
  if (owner) {
    // Telegram users get an account automatically. If that account is still completely empty
    // (no email, no points, no history), release the Telegram ID so it can join the website account.
    const empty = !owner.email && !owner.balance && !owner.totalEarned && !owner.referralCount && !owner.streak
      && !(await Transaction.exists({ user: owner._id })) && !(await MiningSession.exists({ user: owner._id }));
    if (!empty) return 'taken';
    const released = await User.updateOne({ _id: owner._id, telegramId, balance: 0, totalEarned: 0 }, { $unset: { telegramId: '' } });
    if (released.matchedCount === 0) return 'taken';
    if (owner.referredBy) await User.updateOne({ _id: owner.referredBy, referralCount: { $gt: 0 } }, { $inc: { referralCount: -1 } });
  }
  try {
    const r = await User.updateOne(
      { _id: userId, $or: [{ telegramId: { $exists: false } }, { telegramId: null }] },
      { telegramId, telegramUsername: tg.username, telegramLinkedAt: new Date(), telegramBlocked: false },
    );
    return r.matchedCount === 0 ? 'has_other' : 'linked';
  } catch (e) {
    if (e.code === 11000) return 'taken'; // lost a race with another link request
    throw e;
  }
}

export const LINK_MESSAGES = {
  taken: 'This Telegram account already has its own RUBY activity, so it cannot be connected to another account.',
  has_other: 'Your RUBY account is already linked to a different Telegram account.',
};
