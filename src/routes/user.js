import { Router } from 'express';
import { z } from 'zod';
import { Task, TaskCompletion, User, Announcement, Withdrawal, getSettings } from '../models/index.js';
import { auth, wrap, validate } from '../middleware/index.js';
import { credit, debit } from '../services/index.js';
import { getBotUsername } from '../bot/telegramApi.js';

export const tasks = Router();
tasks.use(auth);
tasks.get('/', wrap(async (req, res) => {
  const [list, done] = await Promise.all([Task.find({ active: true }), TaskCompletion.find({ user: req.user._id })]);
  const map = new Map(done.map((d) => [String(d.task), d]));
  res.json(list.map((t) => ({ id: t._id, title: t.title, description: t.description, reward: t.reward, url: t.url, status: map.get(String(t._id))?.completed ? 'completed' : map.has(String(t._id)) ? 'started' : 'new' })));
}));
tasks.post('/:id/start', wrap(async (req, res) => {
  const t = await Task.findOne({ _id: req.params.id, active: true });
  if (!t) return res.status(404).json({ error: 'Task not found' });
  await TaskCompletion.updateOne({ user: req.user._id, task: t._id }, { $setOnInsert: { startedAt: new Date() } }, { upsert: true });
  res.json({ ok: true, url: t.url });
}));
tasks.post('/:id/complete', wrap(async (req, res) => {
  const t = await Task.findOne({ _id: req.params.id, active: true });
  const c = t && await TaskCompletion.findOne({ user: req.user._id, task: t._id });
  if (!c) return res.status(400).json({ error: 'Start the task first' });
  if (Date.now() - c.startedAt < t.minSeconds * 1000) return res.status(400).json({ error: 'Task not finished yet' });
  const flipped = await TaskCompletion.findOneAndUpdate({ _id: c._id, completed: false }, { completed: true, completedAt: new Date() });
  if (!flipped) return res.status(409).json({ error: 'Already completed' });
  const user = await credit(req.user._id, t.reward, 'task', { task: t._id });
  res.json({ claimed: t.reward, balance: user.balance });
}));

export const referrals = Router();
referrals.get('/', auth, wrap(async (req, res) => {
  const friends = await User.find({ referredBy: req.user._id }).select('username firstName createdAt referralPaid').sort({ createdAt: -1 }).limit(50);
  const bot = await getBotUsername();
  res.json({ code: req.user.referralCode, count: req.user.referralCount, reward: (await getSettings()).referralReward, friends, telegramLink: bot ? `https://t.me/${bot}?start=${req.user.referralCode}` : null });
}));

export const leaderboard = Router();
leaderboard.get('/', wrap(async (req, res) => {
  const top = await User.find({ status: 'active' }).sort({ totalEarned: -1 }).limit(50).select('username firstName totalEarned');
  res.json(top.map((u, i) => ({ rank: i + 1, name: u.username || u.firstName || 'Miner', totalEarned: u.totalEarned })));
}));

export const wallet = Router();
wallet.use(auth);
wallet.get('/', wrap(async (req, res) => {
  const st = await getSettings();
  res.json({ balance: req.user.balance, totalEarned: req.user.totalEarned, withdrawalsEnabled: st.withdrawalsEnabled, notice: 'RUBY points are database records with no monetary value. Any future token eligibility will be announced officially.' });
}));
wallet.post('/withdraw', validate(z.object({ amount: z.number().positive().max(1e9), address: z.string().min(10).max(120) })), wrap(async (req, res) => {
  if (!(await getSettings()).withdrawalsEnabled) return res.status(403).json({ error: 'Withdrawals are not enabled' });
  const u = await debit(req.user._id, req.body.amount, 'withdrawal');
  if (!u) return res.status(400).json({ error: 'Insufficient balance' });
  await Withdrawal.create({ user: req.user._id, ...req.body });
  res.status(201).json({ balance: u.balance });
}));

export const announcements = Router();
announcements.get('/', wrap(async (req, res) => res.json(await Announcement.find({ active: true }).sort({ createdAt: -1 }).limit(5))));
