import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const ref = (m) => ({ type: Schema.Types.ObjectId, ref: m });

const userSchema = new Schema({
  username: { type: String, trim: true, maxlength: 40 },
  email: { type: String, lowercase: true, trim: true, unique: true, sparse: true },
  passwordHash: { type: String, select: false },
  telegramId: { type: String, unique: true, sparse: true },
  firstName: { type: String, maxlength: 60 },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  status: { type: String, enum: ['active', 'banned'], default: 'active' },
  balance: { type: Number, default: 0, min: 0 },
  totalEarned: { type: Number, default: 0 },
  referralCode: { type: String, unique: true, index: true },
  referredBy: { ...ref('User'), immutable: true }, // set once at registration, never changeable
  referralPaid: { type: Boolean, default: false },
  referralCount: { type: Number, default: 0 },
  lastDailyAt: Date,
  streak: { type: Number, default: 0 },
  tapDay: String,
  tapsToday: { type: Number, default: 0 },
  walletAddress: String,
  telegramUsername: String,
  telegramLinkedAt: Date,
  telegramBlocked: { type: Boolean, default: false },
}, { timestamps: true });

const sessionSchema = new Schema({
  user: { ...ref('User'), index: true },
  startedAt: { type: Date, default: Date.now },
  endsAt: { type: Date, required: true },
  reward: { type: Number, required: true },
  status: { type: String, enum: ['active', 'claimed'], default: 'active' },
  claimedAt: Date,
  notified: { type: Boolean, default: false },
});
sessionSchema.index({ status: 1, endsAt: 1 });
// Only one active session per user (anti-cheat, enforced by the database)
sessionSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });

const txSchema = new Schema({
  user: { ...ref('User'), index: true },
  type: { type: String, enum: ['mining', 'tap', 'daily', 'task', 'referral', 'adjustment', 'withdrawal', 'refund'], index: true },
  amount: Number, // signed
  balanceAfter: Number,
  meta: Schema.Types.Mixed,
}, { timestamps: true });

const taskSchema = new Schema({
  title: { type: String, required: true, maxlength: 120 },
  description: { type: String, maxlength: 400 },
  reward: { type: Number, required: true, min: 0 },
  url: String,
  minSeconds: { type: Number, default: 10, min: 0 },
  active: { type: Boolean, default: true },
}, { timestamps: true });

const completionSchema = new Schema({
  user: ref('User'), task: ref('Task'),
  startedAt: { type: Date, default: Date.now },
  completed: { type: Boolean, default: false },
  completedAt: Date,
});
completionSchema.index({ user: 1, task: 1 }, { unique: true });

const settingsSchema = new Schema({
  key: { type: String, default: 'main', unique: true },
  miningRatePerHour: { type: Number, default: 5 },
  sessionHours: { type: Number, default: 4 },
  dailyReward: { type: Number, default: 10 },
  referralReward: { type: Number, default: 25 },
  tapReward: { type: Number, default: 0.05 },
  tapDailyCap: { type: Number, default: 200 },
  withdrawalsEnabled: { type: Boolean, default: false },
});

const announcementSchema = new Schema({
  title: { type: String, required: true, maxlength: 120 },
  body: { type: String, maxlength: 1000 },
  active: { type: Boolean, default: true },
}, { timestamps: true });

const withdrawalSchema = new Schema({
  user: ref('User'), amount: Number, address: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
}, { timestamps: true });

// One-time codes that link a logged-in website account to a Telegram account (stored hashed, expire via TTL index)
const linkCodeSchema = new Schema({
  user: ref('User'),
  codeHash: { type: String, unique: true },
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
});

// Referral code captured from the bot's /start payload (a Telegram-signed update), waiting for the user to open the app
const pendingReferralSchema = new Schema({
  telegramId: { type: String, unique: true },
  code: String,
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
});

export const User = model('User', userSchema);
export const PendingReferral = model('PendingReferral', pendingReferralSchema);
export const LinkCode = model('LinkCode', linkCodeSchema);
export const MiningSession = model('MiningSession', sessionSchema);
export const Transaction = model('Transaction', txSchema);
export const Task = model('Task', taskSchema);
export const TaskCompletion = model('TaskCompletion', completionSchema);
export const Settings = model('Settings', settingsSchema);
export const Announcement = model('Announcement', announcementSchema);
export const Withdrawal = model('Withdrawal', withdrawalSchema);

export const getSettings = () => Settings.findOneAndUpdate({ key: 'main' }, {}, { upsert: true, new: true, setDefaultsOnInsert: true });
