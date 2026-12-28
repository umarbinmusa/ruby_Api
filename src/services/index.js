import crypto from 'crypto';
import { User, Transaction } from '../models/index.js';
import { notifyReward, notifyNewReferral } from './notify.js';

const round = (n) => Math.round(n * 10000) / 10000;

// Every balance change goes through here so the ledger always matches the balance.
export async function credit(userId, amount, type, meta = {}) {
  amount = round(amount);
  const user = await User.findByIdAndUpdate(userId, { $inc: { balance: amount, totalEarned: amount > 0 ? amount : 0 } }, { new: true });
  await Transaction.create({ user: userId, type, amount, balanceAfter: user.balance, meta });
  notifyReward(userId, type, amount, meta); // Telegram message for referral/adjustment/refund only; never blocks or throws
  return user;
}

// Atomic debit: fails (returns null) if the balance is too low.
export async function debit(userId, amount, type, meta = {}) {
  amount = round(amount);
  const user = await User.findOneAndUpdate({ _id: userId, balance: { $gte: amount } }, { $inc: { balance: -amount } }, { new: true });
  if (!user) return null;
  await Transaction.create({ user: userId, type, amount: -amount, balanceAfter: user.balance, meta });
  return user;
}

export const newReferralCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();

// Verifies Telegram Mini App initData (HMAC-SHA256) per Telegram docs.
export function verifyInitData(initData, botToken, maxAgeSec = 86400) {
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash || !botToken) return null;
  p.delete('hash');
  const str = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = crypto.createHmac('sha256', secret).update(str).digest('hex');
  const a = Buffer.from(calc), b = Buffer.from(hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const age = Date.now() / 1000 - Number(p.get('auth_date'));
  if (!Number.isFinite(age) || age > maxAgeSec || age < -60) return null; // expired, missing or future timestamp
  try { return JSON.parse(p.get('user')); } catch { return null; }
}

// Creates a user and links the referrer (only at creation, never changeable later).
export async function createUser(fields, refCode) {
  let referredBy;
  if (refCode && typeof refCode === 'string') referredBy = (await User.findOne({ referralCode: refCode }).select('_id telegramId'))?._id;
  const user = await User.create({ ...fields, referralCode: newReferralCode(), referredBy });
  if (referredBy) {
    await User.updateOne({ _id: referredBy }, { $inc: { referralCount: 1 } });
    notifyNewReferral(referredBy, user.username || user.firstName); // never blocks or throws
  }
  return user;
}
