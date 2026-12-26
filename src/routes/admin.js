import { Router } from 'express';
import { z } from 'zod';
import { User, Task, Transaction, MiningSession, Announcement, Withdrawal, Settings, getSettings } from '../models/index.js';
import { auth, requireAdmin, wrap, validate } from '../middleware/index.js';
import { credit } from '../services/index.js';

const r = Router();
r.use(auth, requireAdmin);

r.get('/stats', wrap(async (req, res) => {
  const [users, tasks, sessions, agg, pending] = await Promise.all([
    User.countDocuments(), Task.countDocuments({ active: true }), MiningSession.countDocuments({ status: 'active' }),
    User.aggregate([{ $group: { _id: null, total: { $sum: '$totalEarned' } } }]), Withdrawal.countDocuments({ status: 'pending' }),
  ]);
  res.json({ users, activeTasks: tasks, activeMiners: sessions, totalPoints: agg[0]?.total || 0, pendingWithdrawals: pending });
}));

r.get('/users', wrap(async (req, res) => {
  const q = String(req.query.q || '').slice(0, 40).replace(/[^\w@. -]/g, '');
  const filter = q ? { $or: [{ username: new RegExp(q, 'i') }, { email: new RegExp(q, 'i') }] } : {};
  res.json(await User.find(filter).sort({ createdAt: -1 }).limit(100));
}));
r.patch('/users/:id', validate(z.object({ status: z.enum(['active', 'banned']).optional(), role: z.enum(['user', 'admin']).optional() })), wrap(async (req, res) => {
  res.json(await User.findByIdAndUpdate(req.params.id, req.body, { new: true }));
}));
r.post('/users/:id/adjust', validate(z.object({ amount: z.number().min(-1e7).max(1e7), reason: z.string().max(200) })), wrap(async (req, res) => {
  res.json(await credit(req.params.id, req.body.amount, 'adjustment', { by: req.user._id, reason: req.body.reason }));
}));

const taskBody = z.object({ title: z.string().min(2).max(120), description: z.string().max(400).optional(), reward: z.number().min(0).max(1e6), url: z.string().url().optional(), minSeconds: z.number().min(0).max(3600).optional(), active: z.boolean().optional() });
r.get('/tasks', wrap(async (req, res) => res.json(await Task.find().sort({ createdAt: -1 }))));
r.post('/tasks', validate(taskBody), wrap(async (req, res) => res.status(201).json(await Task.create(req.body))));
r.put('/tasks/:id', validate(taskBody.partial()), wrap(async (req, res) => res.json(await Task.findByIdAndUpdate(req.params.id, req.body, { new: true }))));
r.delete('/tasks/:id', wrap(async (req, res) => { await Task.findByIdAndDelete(req.params.id); res.json({ ok: true }); }));

const settingsBody = z.object({ miningRatePerHour: z.number().min(0).max(1e4), sessionHours: z.number().min(0.25).max(48), dailyReward: z.number().min(0).max(1e4), referralReward: z.number().min(0).max(1e4), tapReward: z.number().min(0).max(100), tapDailyCap: z.number().int().min(0).max(1e5), withdrawalsEnabled: z.boolean() }).partial();
r.get('/settings', wrap(async (req, res) => res.json(await getSettings())));
r.put('/settings', validate(settingsBody), wrap(async (req, res) => res.json(await Settings.findOneAndUpdate({ key: 'main' }, req.body, { new: true, upsert: true }))));

r.get('/transactions', wrap(async (req, res) => res.json(await Transaction.find().sort({ createdAt: -1 }).limit(100).populate('user', 'username email'))));

r.get('/announcements', wrap(async (req, res) => res.json(await Announcement.find().sort({ createdAt: -1 }))));
r.post('/announcements', validate(z.object({ title: z.string().min(2).max(120), body: z.string().max(1000).optional() })), wrap(async (req, res) => res.status(201).json(await Announcement.create(req.body))));
r.delete('/announcements/:id', wrap(async (req, res) => { await Announcement.findByIdAndDelete(req.params.id); res.json({ ok: true }); }));

r.get('/withdrawals', wrap(async (req, res) => res.json(await Withdrawal.find().sort({ createdAt: -1 }).limit(100).populate('user', 'username email'))));
r.patch('/withdrawals/:id', validate(z.object({ status: z.enum(['approved', 'rejected']) })), wrap(async (req, res) => {
  const w = await Withdrawal.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status: req.body.status }, { new: true });
  if (!w) return res.status(400).json({ error: 'Already processed' });
  if (w.status === 'rejected') await credit(w.user, w.amount, 'refund', { withdrawal: w._id });
  res.json(w);
}));
export default r;
