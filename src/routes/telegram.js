import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/index.js';
import { auth, validate, wrap, signToken } from '../middleware/index.js';
import { verifyInitData } from '../services/index.js';
import { createLinkCode, linkTelegram, LINK_MESSAGES } from '../services/telegramLink.js';
import { getBotUsername } from '../bot/telegramApi.js';

const r = Router();
r.use(rateLimit({ windowMs: 60_000, max: 40 }));
const initBody = z.object({ initData: z.string().min(10).max(4000) });
const verify = (initData) => verifyInitData(initData, process.env.TELEGRAM_BOT_TOKEN);
const BAD = { error: 'Telegram verification failed or expired. Please close and reopen the app from Telegram.' };

// Mini App start-up: is this Telegram user already linked to a RUBY account?
// Signature and timestamp are checked on the server; the client's claims are never trusted.
r.post('/session', validate(initBody), wrap(async (req, res) => {
  const tg = verify(req.body.initData);
  if (!tg) return res.status(401).json(BAD);
  const user = await User.findOne({ telegramId: String(tg.id) });
  if (!user) return res.json({ linked: false });
  if (user.status !== 'active') return res.status(403).json({ error: 'Account banned' });
  User.updateOne({ _id: user._id }, { telegramUsername: tg.username, telegramBlocked: false }).catch(() => {});
  res.json({ linked: true, token: signToken(user) });
}));

// Link the verified Telegram user to the account that is currently logged in.
r.post('/link', auth, validate(initBody), wrap(async (req, res) => {
  const tg = verify(req.body.initData);
  if (!tg) return res.status(401).json(BAD);
  const result = await linkTelegram(req.user._id, tg);
  if (result === 'linked' || result === 'already') return res.json({ linked: true });
  res.status(409).json({ error: LINK_MESSAGES[result] });
}));

// Website -> Telegram: a one-time code the user sends to the bot (or opens as a deep link).
r.post('/link-code', rateLimit({ windowMs: 60_000, max: 5 }), auth, wrap(async (req, res) => {
  if (req.user.telegramId) return res.status(409).json({ error: 'Telegram is already connected to this account' });
  const code = await createLinkCode(req.user._id);
  const bot = await getBotUsername();
  res.json({ code, expiresInSec: 600, deepLink: bot ? `https://t.me/${bot}?start=link_${code}` : null });
}));

export default r;
