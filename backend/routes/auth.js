const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { get, run, all } = require('../database');
const { authMiddleware, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

const AVATAR_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#059669', '#d97706', '#dc2626', '#db2777'];
const pickColor = () => AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const exists = await get('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const avatarColor = pickColor();
    const result = await run(
      'INSERT INTO users (name, email, password, avatar_color) VALUES (?, ?, ?, ?)',
      [name.trim(), normalizedEmail, hash, avatarColor]
    );

    const user = { id: result.id, name: name.trim(), email: normalizedEmail, avatar_color: avatarColor };
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, {
      expiresIn: '7d'
    });

    res.status(201).json({ message: 'Registration successful.', token, user });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const row = await get('SELECT * FROM users WHERE email = ?', [normalizedEmail]);
    if (!row) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, row.password);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = { id: row.id, name: row.name, email: row.email, avatar_color: row.avatar_color };
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, {
      expiresIn: '7d'
    });

    res.json({ message: 'Login successful.', token, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

// GET /api/auth/me
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const user = await get('SELECT id, name, email, avatar_color, created_at FROM users WHERE id = ?', [
      req.user.id
    ]);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load user.' });
  }
});

// GET /api/auth/users?q=
router.get('/users', authMiddleware, async (req, res) => {
  try {
    const q = `%${(req.query.q || '').trim().toLowerCase()}%`;
    const users = await all(
      'SELECT id, name, email, avatar_color FROM users WHERE LOWER(name) LIKE ? OR LOWER(email) LIKE ? LIMIT 15',
      [q, q]
    );
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: 'Failed to search users.' });
  }
});

module.exports = router;
