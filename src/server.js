import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { connectDB } from './config/db.js';
import { errorHandler } from './middleware/index.js';
import auth from './routes/auth.js';
import mining from './routes/mining.js';
import admin from './routes/admin.js';
import { tasks, referrals, leaderboard, wallet, announcements } from './routes/user.js';
import { handleUpdate } from './bot/bot.js';
import telegram from './routes/telegram.js';
import { startNotifier } from './services/notify.js';

for (const k of ['MONGODB_URI', 'JWT_SECRET']) if (!process.env[k]) throw new Error(`Missing env ${k}`);
const app = express();
app.set('trust proxy', 1);
app.use(helmet());

// Allowed websites. Comma-separated in CLIENT_URL; trailing slashes and spaces are ignored.
const allowed = (process.env.CLIENT_URL || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(cors({ origin: allowed }));

app.use(express.json({ limit: '10kb' }));
app.use(rateLimit({ windowMs: 60_000, max: 120 }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60_000, max: 30 }), auth);

app.get('/api/health', (_, res) => res.json({ ok: true, name: 'RUBY API' }));
app.use('/api/mining', mining);
app.use('/api/tasks', tasks);
app.use('/api/referrals', referrals);
app.use('/api/leaderboard', leaderboard);
app.use('/api/wallet', wallet);
app.use('/api/announcements', announcements);
app.use('/api/admin', admin);
app.use('/api/telegram', telegram);
app.post('/api/bot/webhook/:secret', (req, res) => {
  if (req.params.secret !== process.env.TELEGRAM_WEBHOOK_SECRET) return res.sendStatus(403);
  handleUpdate(req.body).catch(console.error);
  res.sendStatus(200);
});
app.use(errorHandler);

await connectDB();
startNotifier();
app.listen(process.env.PORT || 5000, () => console.log('RUBY API running'));