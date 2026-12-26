import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { MiningSession, Transaction, User, getSettings } from '../models/index.js';
import { auth, wrap } from '../middleware/index.js';
import { credit } from '../services/index.js';

const r = Router();
r.use(auth);
const tapLimiter = rateLimit({ windowMs: 1000, max: 6, keyGenerator: (req) => String(req.user._id), validate: false });

r.get('/status', wrap(async (req, res) => {
  const s = await MiningSession.findOne({ user: req.user._id, status: 'active' });
  const settings = await getSettings();
  res.json({
    active: !!s, endsAt: s?.endsAt, reward: s?.reward, ready: !!s && s.endsAt <= new Date(), serverTime: new Date(),
    sessionHours: settings.sessionHours, ratePerHour: settings.miningRatePerHour,
  });
}));

r.post('/start', wrap(async (req, res) => {
  const st = await getSettings();
  const endsAt = new Date(Date.now() + st.sessionHours * 3600e3);
  try {
    const s = await MiningSession.create({ user: req.user._id, endsAt, reward: st.sessionHours * st.miningRatePerHour });
    res.status(201).json({ endsAt: s.endsAt, reward: s.reward });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'A mining session is already running' });
    throw e;
  }
}));

r.post('/claim', wrap(async (req, res) => {
  const now = new Date();
  // Atomic: only one request can flip active -> claimed, and only after the timer ends.
  const s = await MiningSession.findOneAndUpdate({ user: req.user._id, status: 'active', endsAt: { $lte: now } }, { status: 'claimed', claimedAt: now }, { new: true });
  if (!s) return res.status(400).json({ error: 'Nothing to claim yet' });
  const user = await credit(req.user._id, s.reward, 'mining', { session: s._id });
  // Referral reward is paid once, after the invitee's first real claim.
  if (req.user.referredBy) {
    const flagged = await User.findOneAndUpdate({ _id: req.user._id, referralPaid: false }, { referralPaid: true });
    if (flagged) await credit(req.user.referredBy, (await getSettings()).referralReward, 'referral', { from: req.user._id });
  }
  res.json({ claimed: s.reward, balance: user.balance });
}));

r.post('/tap', tapLimiter, wrap(async (req, res) => {
  const st = await getSettings();
  const day = new Date().toISOString().slice(0, 10);
  let u = await User.findOneAndUpdate({ _id: req.user._id, tapDay: day, tapsToday: { $lt: st.tapDailyCap } }, { $inc: { tapsToday: 1 } });
  if (!u) u = await User.findOneAndUpdate({ _id: req.user._id, tapDay: { $ne: day } }, { tapDay: day, tapsToday: 1 });
  if (!u) return res.status(429).json({ error: 'Daily tap limit reached' });
  const user = await credit(req.user._id, st.tapReward, 'tap');
  res.json({ balance: user.balance });
}));

r.post('/daily', wrap(async (req, res) => {
  const st = await getSettings();
  const now = new Date();
  const cutoff = new Date(now - 20 * 3600e3);
  const prev = req.user.lastDailyAt;
  const streak = prev && now - prev < 48 * 3600e3 ? req.user.streak + 1 : 1;
  const u = await User.findOneAndUpdate({ _id: req.user._id, $or: [{ lastDailyAt: null }, { lastDailyAt: { $lte: cutoff } }] }, { lastDailyAt: now, streak });
  if (!u) return res.status(400).json({ error: 'Daily reward already claimed' });
  const amount = st.dailyReward * (1 + Math.min(streak - 1, 6) * 0.1);
  const user = await credit(req.user._id, amount, 'daily', { streak });
  res.json({ claimed: amount, streak, balance: user.balance });
}));

r.get('/history', wrap(async (req, res) => {
  const items = await Transaction.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50);
  res.json(items);
}));
export default r;
