const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticate, setSession, clearSession } = require('../middleware/auth');

const router = express.Router();
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, phone: user.phone, roles: JSON.parse(user.roles), active_mode: user.active_mode || 'driver', rating_avg: Number(user.rating_avg) || 0, rating_count: Number(user.rating_count) || 0 });

router.post('/register', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 80) return res.status(400).json({ ok: false, error: 'Enter your name (2 to 80 characters).' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
  if (password.length < 8) return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
  if (phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15) return res.status(400).json({ ok: false, error: 'Enter a valid phone number.' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return res.status(409).json({ ok: false, error: 'An account with that email already exists.' });

  const passwordHash = await bcrypt.hash(password, 10);
  try {
    const roles = req.body.host === true || req.body.host === 'true' ? '["driver","host"]' : '["driver"]';
    const activeMode = roles.includes('host') ? 'host' : 'driver';
    const result = db.prepare('INSERT INTO users (name, email, phone, password_hash, roles, active_mode) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, email, phone, passwordHash, roles, activeMode);
    setSession(res, Number(result.lastInsertRowid), true);
    const user = db.prepare('SELECT id, name, email, phone, roles, active_mode, rating_avg, rating_count FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
    res.status(201).json({ ok: true, data: { user: publicUser(user) } });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ ok: false, error: 'An account with that email already exists.' });
    res.status(500).json({ ok: false, error: 'Could not create your account. Please try again.' });
  }
});

router.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT id, name, email, phone, password_hash, roles, active_mode, rating_avg, rating_count FROM users WHERE email = ?').get(email);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ ok: false, error: 'Email or password is incorrect.' });
  }
  setSession(res, user.id, req.body.remember === true || req.body.remember === 'true');
  res.json({ ok: true, data: { user: publicUser(user) } });
});

router.get('/me', authenticate, (req, res) => res.json({ ok: true, data: { user: req.user } }));
router.post('/mode', authenticate, (req, res) => {
  const mode = String(req.body.mode || '');
  if (!['driver', 'host'].includes(mode)) return res.status(400).json({ ok: false, error: 'Choose driver or host mode.' });
  if (mode === 'host' && !req.user.roles.includes('host')) return res.status(403).json({ ok: false, error: 'Enable host access before switching to host mode.' });
  db.prepare('UPDATE users SET active_mode = ? WHERE id = ?').run(mode, req.user.id);
  res.json({ ok: true, data: { user: { ...req.user, active_mode: mode } } });
});
router.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true, data: { loggedOut: true } });
});
router.post('/become-host', authenticate, (req, res) => {
  const roles = [...new Set([...req.user.roles, 'host'])];
  db.prepare("UPDATE users SET roles = ?, active_mode = 'host' WHERE id = ?").run(JSON.stringify(roles), req.user.id);
  res.json({ ok: true, data: { user: { ...req.user, roles, active_mode: 'host' } } });
});

module.exports = router;
