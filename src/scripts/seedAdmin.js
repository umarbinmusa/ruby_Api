import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/db.js';
import { User, Task, getSettings } from '../models/index.js';
import { newReferralCode } from '../services/index.js';

await connectDB();
await getSettings();
const email = process.env.ADMIN_EMAIL;
if (!(await User.findOne({ email }))) {
  await User.create({ email, username: 'admin', role: 'admin', referralCode: newReferralCode(), passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12) });
  console.log('Admin created:', email);
}
if (!(await Task.countDocuments())) await Task.create({ title: 'Join the RUBY Telegram channel', description: 'Open the channel, then come back to claim.', reward: 20, url: 'https://t.me/', minSeconds: 15 });
process.exit(0);
