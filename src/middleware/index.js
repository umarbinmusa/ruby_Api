import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';

export const signToken = (user) => jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });

export async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const { id } = jwt.verify(token, process.env.JWT_SECRET);
    // Always re-read the user: role and ban status come from the database, never the token.
    const user = await User.findById(id);
    if (!user || user.status !== 'active') return res.status(401).json({ error: 'Unauthorized' });
    req.user = user;
    next();
  } catch { res.status(401).json({ error: 'Unauthorized' }); }
}

export const requireAdmin = (req, res, next) =>
  req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin only' });

export const validate = (schema, part = 'body') => (req, res, next) => {
  const r = schema.safeParse(req[part]);
  if (!r.success) return res.status(400).json({ error: 'Invalid input', details: r.error.flatten().fieldErrors });
  req[part] = r.data;
  next();
};

export const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export function errorHandler(err, req, res, _next) {
  if (err.code === 11000) return res.status(409).json({ error: 'Already exists' });
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
}
