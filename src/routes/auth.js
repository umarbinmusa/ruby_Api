import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/index.js';
import { validate, wrap, signToken, auth } from '../middleware/index.js';
import { verifyInitData, createUser } from '../services/index.js';
import { takePendingReferral } from '../services/referral.js';

const r = Router();
const creds = z.object({ email: z.string().email().max(120), password: z.string().min(8).max(100) });

r.post('/register', validate(creds.extend({ username: z.string().min(2).max(40), ref: z.string().max(16).optional() })), wrap(async (req, res) => {
  const { email, password, username, ref } = req.body;
  const user = await createUser({ email, username, passwordHash: await bcrypt.hash(password, 12) }, ref);
  res.status(201).json({ token: signToken(user) });
}));

r.post('/login', validate(creds), wrap(async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select('+passwordHash');
  const ok = user?.passwordHash && await bcrypt.compare(req.body.password, user.passwordHash);
  if (!ok || user.status !== 'active') return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: signToken(user) });
}));

r.post('/telegram', validate(z.object({ initData: z.string().max(4000), ref: z.string().max(16).optional() })), wrap(async (req, res) => {
  const tg = verifyInitData(req.body.initData, process.env.TELEGRAM_BOT_TOKEN);
  if (!tg) return res.status(401).json({ error: 'Telegram verification failed' });
  let user = await User.findOne({ telegramId: String(tg.id) });
  if (!user) {
    // Referral comes from the bot's /start payload (server-side record); the browser value is only a fallback, and createUser validates either
    const ref = (await takePendingReferral(tg.id)) || req.body.ref;
    user = await createUser({ telegramId: String(tg.id), firstName: tg.first_name, username: tg.username || tg.first_name }, ref);
  }
  if (user.status !== 'active') return res.status(403).json({ error: 'Account banned' });
  res.json({ token: signToken(user) });
}));

r.get('/me', auth, (req, res) => {
  const u = req.user;
  res.json({ id: u._id, username: u.username, firstName: u.firstName, role: u.role, balance: u.balance, totalEarned: u.totalEarned, referralCode: u.referralCode, referralCount: u.referralCount, streak: u.streak, lastDailyAt: u.lastDailyAt, telegramLinked: !!u.telegramId, hasEmail: !!u.email });
});
export default r;
