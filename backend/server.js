/**
 * TEN Social — Production-ready lightweight backend
 * Node.js 22+ built-in node:sqlite
 */
try { require('dotenv').config(); } catch (e) { /* optional */ }

// manual .env load fallback
try {
  const envPath = require('path').join(__dirname, '.env');
  if (require('fs').existsSync(envPath)) {
    require('fs').readFileSync(envPath, 'utf8').split('\n').forEach(line => {
      const m = line.match(/^([^#=]+)=(.*)$/);
      if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim();
    });
  }
} catch {}

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || ('CHANGE_ME_IN_PRODUCTION_' + uuidv4());
const JWT_EXPIRES = process.env.JWT_EXPIRES || '7d';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'ten.db');
const ROOT_DIR = path.join(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const APP_DIR = path.join(ROOT_DIR, 'app');
const IS_PROD = process.env.NODE_ENV === 'production';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  handle        TEXT UNIQUE NOT NULL COLLATE NOCASE,
  email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  bio           TEXT DEFAULT '',
  avatar_color  TEXT DEFAULT '#e11d2e',
  emoji         TEXT DEFAULT '🔥',
  phone         TEXT DEFAULT '',
  is_verified   INTEGER DEFAULT 0,
  is_premium    INTEGER DEFAULT 0,
  role          TEXT DEFAULT 'user',
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts (
  id            TEXT PRIMARY KEY,
  author_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  image         TEXT,
  reply_to_id   TEXT,
  like_count    INTEGER DEFAULT 0,
  repost_count  INTEGER DEFAULT 0,
  reply_count   INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, followee_id)
);
CREATE TABLE IF NOT EXISTS likes (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id       TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at    TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id       TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at    TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id            TEXT PRIMARY KEY,
  post_id       TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS conversations (
  id            TEXT PRIMARY KEY,
  user_a        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at    TEXT DEFAULT (datetime('now')),
  UNIQUE(user_a, user_b)
);
CREATE TABLE IF NOT EXISTS messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text             TEXT NOT NULL,
  created_at       TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
`);

for (const sql of [
  "ALTER TABLE users ADD COLUMN emoji TEXT DEFAULT '🔥'",
  "ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''",
  "ALTER TABLE users ADD COLUMN is_premium INTEGER DEFAULT 0",
  "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'",
  "ALTER TABLE posts ADD COLUMN image TEXT",
]) { try { db.exec(sql); } catch {} }

if (db.prepare('SELECT COUNT(*) as c FROM users').get().c === 0) {
  const hash = bcrypt.hashSync('password123', 12);
  const seedUsers = [
    { id: 'u_ten', handle: 'ten', email: 'ten@ten.social', name: 'TEN', emoji: '✨', verified: 1, premium: 1, role: 'company', bio: 'Официальный аккаунт TEN.' },
    { id: 'u_anna', handle: 'annasm', email: 'anna@example.com', name: 'Анна Смирнова', emoji: '💻', verified: 1, premium: 0, role: 'blogger', bio: 'Frontend. Код и жизнь.' },
    { id: 'u_devops', handle: 'devopsguru', email: 'devops@example.com', name: 'DevOps Guru', emoji: '⚙️', verified: 0, premium: 0, role: 'blogger', bio: 'K8s, Kafka.' },
    { id: 'u_maria', handle: 'maria_k', email: 'maria@example.com', name: 'Мария Козлова', emoji: '🎨', verified: 0, premium: 0, role: 'user', bio: 'Дизайнер.' },
    { id: 'u_me', handle: 'ten_user', email: 'user@ten.social', name: 'Demo User', emoji: '🔥', verified: 0, premium: 0, role: 'user', bio: 'Демо.' },
  ];
  const insU = db.prepare(`INSERT INTO users (id, handle, email, password_hash, display_name, bio, emoji, is_verified, is_premium, role) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  for (const u of seedUsers) insU.run(u.id, u.handle, u.email, hash, u.name, u.bio, u.emoji, u.verified, u.premium, u.role);
  const postsData = [
    { id: 'p1', author: 'u_ten', text: 'Добро пожаловать в TEN.\n\nКороткие посты. Живые обсуждения.\n\n#TEN #старт', likes: 42, reposts: 8, replies: 2 },
    { id: 'p2', author: 'u_anna', text: 'Первый день в TEN. #TEN', likes: 15, reposts: 2, replies: 0 },
    { id: 'p3', author: 'u_devops', text: 'Гибридный fan-out с первого дня. #WebDev', likes: 11, reposts: 3, replies: 0 },
  ];
  const insP = db.prepare(`INSERT INTO posts (id, author_id, text, like_count, repost_count, reply_count, created_at) VALUES (?,?,?,?,?,?, datetime('now', ?))`);
  postsData.forEach((p, i) => insP.run(p.id, p.author, p.text, p.likes, p.reposts, p.replies, `-${(i + 1) * 20} minutes`));
  const insC = db.prepare(`INSERT INTO comments (id, post_id, author_id, text) VALUES (?,?,?,?)`);
  insC.run('c1', 'p1', 'u_anna', 'Отличный старт!');
  insC.run('c2', 'p1', 'u_maria', 'Уже пишу первый пост');
  [['u_me', 'u_ten'], ['u_me', 'u_anna'], ['u_anna', 'u_ten']].forEach(([a, b]) => {
    db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?,?)').run(a, b);
  });
  console.log('✓ Seeded users (password: password123)');
}

const app = express();
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(morgan(IS_PROD ? 'combined' : 'dev'));
app.use(cors({ origin: process.env.CORS_ORIGIN === 'true' ? true : (process.env.CORS_ORIGIN || true), credentials: true }));
app.use(express.json({ limit: '2mb' }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 180, standardHeaders: true, legacyHeaders: false });

function signToken(user) {
  return jwt.sign({ sub: user.id, handle: user.handle }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const user = db.prepare(`SELECT id, handle, email, display_name, bio, emoji, avatar_color, is_verified, is_premium, role, created_at FROM users WHERE id = ?`).get(payload.sub);
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = user; next();
  } catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
}
function optionalAuth(req, res, next) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7), JWT_SECRET);
      req.user = db.prepare(`SELECT id, handle, display_name, bio, emoji, avatar_color, is_verified, is_premium, role FROM users WHERE id = ?`).get(payload.sub);
    } catch {}
  }
  next();
}
function sanitizeText(t) {
  if (typeof t !== 'string') return '';
  return t.slice(0, 4000).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}
function pairKey(a, b) { return a < b ? [a, b] : [b, a]; }
function mapPost(row, uid) {
  const comments = db.prepare(`
    SELECT c.id, c.text, c.created_at, u.handle as author, u.display_name as name, u.emoji, u.is_verified as verified
    FROM comments c JOIN users u ON u.id = c.author_id
    WHERE c.post_id = ? ORDER BY c.created_at ASC LIMIT 100
  `).all(row.id);
  return {
    id: row.id, author: row.handle, name: row.display_name, emoji: row.emoji, verified: !!row.is_verified,
    text: row.text, image: row.image || null, likes: row.like_count || 0, reposts: row.repost_count || 0,
    comments: comments.map(c => ({ id: c.id, text: c.text, author: c.author, name: c.name, emoji: c.emoji, verified: !!c.verified, createdAt: c.created_at })),
    liked: uid ? !!db.prepare('SELECT 1 FROM likes WHERE user_id=? AND post_id=?').get(uid, row.id) : false,
    saved: uid ? !!db.prepare('SELECT 1 FROM bookmarks WHERE user_id=? AND post_id=?').get(uid, row.id) : false,
    createdAt: row.created_at,
  };
}

app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'TEN API', time: new Date().toISOString() }));

app.post('/api/auth/register', authLimiter, (req, res) => {
  const { handle, email, password, displayName, phone, emoji, role } = req.body || {};
  if (!handle || !email || !password || !displayName) return res.status(400).json({ error: 'handle, email, password, displayName required' });
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(handle)) return res.status(400).json({ error: 'handle: 3–16' });
  if (password.length < 6) return res.status(400).json({ error: 'password min 6' });
  const id = 'u_' + uuidv4().replace(/-/g, '').slice(0, 12);
  try {
    db.prepare(`INSERT INTO users (id, handle, email, password_hash, display_name, phone, emoji, role) VALUES (?,?,?,?,?,?,?,?)`).run(
      id, handle.toLowerCase(), email.toLowerCase(), bcrypt.hashSync(password, 12),
      sanitizeText(displayName).slice(0, 50), (phone || '').replace(/[^0-9+]/g, '').slice(0, 20),
      (emoji || '🔥').slice(0, 4), role === 'blogger' ? 'blogger' : 'user'
    );
    const user = db.prepare(`SELECT id, handle, email, display_name, bio, emoji, avatar_color, is_verified, is_premium, role FROM users WHERE id = ?`).get(id);
    res.status(201).json({ user, token: signToken(user) });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'handle or email taken' });
    console.error(e); res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { login, password } = req.body || {};
  if (!login || !password) return res.status(400).json({ error: 'login and password required' });
  const user = db.prepare(`SELECT * FROM users WHERE handle = ? OR email = ?`).get(login.toLowerCase(), login.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials' });
  const safe = { id: user.id, handle: user.handle, email: user.email, display_name: user.display_name, bio: user.bio, emoji: user.emoji, avatar_color: user.avatar_color, is_verified: user.is_verified, is_premium: user.is_premium, role: user.role };
  res.json({ user: safe, token: signToken(safe) });
});

app.get('/api/me', authMiddleware, (req, res) => res.json({ user: req.user }));

app.get('/api/posts', optionalAuth, apiLimiter, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 40, 80);
  const offset = parseInt(req.query.offset) || 0;
  let rows;
  if (req.query.feed === 'following' && req.user) {
    rows = db.prepare(`SELECT p.*, u.handle, u.display_name, u.emoji, u.is_verified FROM posts p JOIN users u ON u.id = p.author_id
      WHERE p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?) OR p.author_id = ?
      ORDER BY p.created_at DESC LIMIT ? OFFSET ?`).all(req.user.id, req.user.id, limit, offset);
  } else {
    rows = db.prepare(`SELECT p.*, u.handle, u.display_name, u.emoji, u.is_verified FROM posts p JOIN users u ON u.id = p.author_id
      ORDER BY p.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset);
  }
  res.json({ posts: rows.map(r => mapPost(r, req.user?.id)) });
});

app.post('/api/posts', authMiddleware, apiLimiter, (req, res) => {
  const text = sanitizeText(req.body?.text || '');
  const image = typeof req.body?.image === 'string' ? req.body.image.slice(0, 1500000) : null;
  if (!text && !image) return res.status(400).json({ error: 'empty post' });
  const id = 'p_' + uuidv4().replace(/-/g, '').slice(0, 12);
  db.prepare(`INSERT INTO posts (id, author_id, text, image) VALUES (?,?,?,?)`).run(id, req.user.id, text || '', image);
  const row = db.prepare(`SELECT p.*, u.handle, u.display_name, u.emoji, u.is_verified FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?`).get(id);
  res.status(201).json({ post: mapPost(row, req.user.id) });
});

app.post('/api/posts/:id/like', authMiddleware, apiLimiter, (req, res) => {
  const post = db.prepare('SELECT id, like_count FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'not found' });
  const exists = db.prepare('SELECT 1 FROM likes WHERE user_id=? AND post_id=?').get(req.user.id, post.id);
  if (exists) {
    db.prepare('DELETE FROM likes WHERE user_id=? AND post_id=?').run(req.user.id, post.id);
    db.prepare('UPDATE posts SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?').run(post.id);
    return res.json({ liked: false, likes: Math.max(0, (post.like_count || 0) - 1) });
  }
  db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?,?)').run(req.user.id, post.id);
  db.prepare('UPDATE posts SET like_count = like_count + 1 WHERE id = ?').run(post.id);
  res.json({ liked: true, likes: (post.like_count || 0) + 1 });
});

app.post('/api/posts/:id/bookmark', authMiddleware, apiLimiter, (req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'not found' });
  const exists = db.prepare('SELECT 1 FROM bookmarks WHERE user_id=? AND post_id=?').get(req.user.id, post.id);
  if (exists) {
    db.prepare('DELETE FROM bookmarks WHERE user_id=? AND post_id=?').run(req.user.id, post.id);
    return res.json({ saved: false });
  }
  db.prepare('INSERT INTO bookmarks (user_id, post_id) VALUES (?,?)').run(req.user.id, post.id);
  res.json({ saved: true });
});

app.post('/api/posts/:id/comments', authMiddleware, apiLimiter, (req, res) => {
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'not found' });
  const text = sanitizeText(req.body?.text || '').slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'empty' });
  const id = 'c_' + uuidv4().replace(/-/g, '').slice(0, 12);
  db.prepare('INSERT INTO comments (id, post_id, author_id, text) VALUES (?,?,?,?)').run(id, post.id, req.user.id, text);
  db.prepare('UPDATE posts SET reply_count = reply_count + 1 WHERE id = ?').run(post.id);
  res.status(201).json({ comment: { id, text, author: req.user.handle, name: req.user.display_name, emoji: req.user.emoji, verified: !!req.user.is_verified, createdAt: new Date().toISOString() } });
});

app.get('/api/users/:handle', optionalAuth, (req, res) => {
  const u = db.prepare(`SELECT id, handle, display_name, bio, emoji, avatar_color, is_verified, is_premium, role, created_at FROM users WHERE handle = ?`).get(req.params.handle.toLowerCase());
  if (!u) return res.status(404).json({ error: 'not found' });
  const followers = db.prepare('SELECT COUNT(*) as c FROM follows WHERE followee_id = ?').get(u.id).c;
  const following = db.prepare('SELECT COUNT(*) as c FROM follows WHERE follower_id = ?').get(u.id).c;
  const isFollowing = req.user ? !!db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=?').get(req.user.id, u.id) : false;
  res.json({ user: { id: u.id, handle: u.handle, name: u.display_name, bio: u.bio, emoji: u.emoji, verified: !!u.is_verified, premium: !!u.is_premium, role: u.role, followers, following, isFollowing, createdAt: u.created_at } });
});

app.post('/api/users/:handle/follow', authMiddleware, apiLimiter, (req, res) => {
  const target = db.prepare('SELECT id FROM users WHERE handle = ?').get(req.params.handle.toLowerCase());
  if (!target) return res.status(404).json({ error: 'not found' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'cannot follow self' });
  const already = db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=?').get(req.user.id, target.id);
  if (already) {
    db.prepare('DELETE FROM follows WHERE follower_id=? AND followee_id=?').run(req.user.id, target.id);
    return res.json({ following: false });
  }
  db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?,?)').run(req.user.id, target.id);
  res.json({ following: true });
});

app.get('/api/users/check/:handle', apiLimiter, (req, res) => {
  const h = (req.params.handle || '').toLowerCase();
  if (!/^[a-z0-9_]{3,16}$/.test(h)) return res.json({ available: false, reason: 'invalid' });
  if (h === 'ten') return res.json({ available: false, reason: 'reserved' });
  res.json({ available: !db.prepare('SELECT 1 FROM users WHERE handle = ?').get(h) });
});

app.get('/api/conversations', authMiddleware, apiLimiter, (req, res) => {
  const rows = db.prepare(`
    SELECT c.id, c.updated_at,
      CASE WHEN c.user_a = ? THEN ub.handle ELSE ua.handle END as peer_handle,
      CASE WHEN c.user_a = ? THEN ub.display_name ELSE ua.display_name END as peer_name,
      CASE WHEN c.user_a = ? THEN ub.emoji ELSE ua.emoji END as peer_emoji
    FROM conversations c JOIN users ua ON ua.id = c.user_a JOIN users ub ON ub.id = c.user_b
    WHERE c.user_a = ? OR c.user_b = ? ORDER BY c.updated_at DESC
  `).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json({
    conversations: rows.map(r => {
      const last = db.prepare(`SELECT text, created_at, sender_id FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1`).get(r.id);
      return { id: r.id, peer: { handle: r.peer_handle, name: r.peer_name, emoji: r.peer_emoji }, lastMessage: last ? last.text : '', lastAt: last ? last.created_at : r.updated_at, fromMe: last ? last.sender_id === req.user.id : false };
    }),
  });
});

app.post('/api/conversations', authMiddleware, apiLimiter, (req, res) => {
  const peer = db.prepare('SELECT id, handle, display_name, emoji FROM users WHERE handle = ?').get((req.body?.handle || '').toLowerCase());
  if (!peer) return res.status(404).json({ error: 'user not found' });
  if (peer.id === req.user.id) return res.status(400).json({ error: 'cannot message self' });
  const [a, b] = pairKey(req.user.id, peer.id);
  let conv = db.prepare('SELECT id FROM conversations WHERE user_a=? AND user_b=?').get(a, b);
  if (!conv) {
    const id = 'cv_' + uuidv4().replace(/-/g, '').slice(0, 12);
    db.prepare('INSERT INTO conversations (id, user_a, user_b) VALUES (?,?,?)').run(id, a, b);
    conv = { id };
  }
  res.json({ id: conv.id, peer: { handle: peer.handle, name: peer.display_name, emoji: peer.emoji } });
});

app.get('/api/conversations/:id/messages', authMiddleware, apiLimiter, (req, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!conv || (conv.user_a !== req.user.id && conv.user_b !== req.user.id)) return res.status(404).json({ error: 'not found' });
  const rows = db.prepare(`SELECT m.id, m.text, m.created_at, m.sender_id, u.handle as author FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.conversation_id = ? ORDER BY m.created_at ASC LIMIT 200`).all(conv.id);
  res.json({ messages: rows.map(m => ({ id: m.id, text: m.text, author: m.author, fromMe: m.sender_id === req.user.id, createdAt: m.created_at })) });
});

app.post('/api/conversations/:id/messages', authMiddleware, apiLimiter, (req, res) => {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!conv || (conv.user_a !== req.user.id && conv.user_b !== req.user.id)) return res.status(404).json({ error: 'not found' });
  const text = sanitizeText(req.body?.text || '').slice(0, 2000);
  if (!text) return res.status(400).json({ error: 'empty' });
  const id = 'm_' + uuidv4().replace(/-/g, '').slice(0, 12);
  db.prepare('INSERT INTO messages (id, conversation_id, sender_id, text) VALUES (?,?,?,?)').run(id, conv.id, req.user.id, text);
  db.prepare(`UPDATE conversations SET updated_at = datetime('now') WHERE id = ?`).run(conv.id);
  res.status(201).json({ message: { id, text, author: req.user.handle, fromMe: true, createdAt: new Date().toISOString() } });
});

app.get('/api/trends', apiLimiter, (req, res) => {
  const rows = db.prepare(`SELECT text FROM posts WHERE created_at > datetime('now', '-7 days') LIMIT 500`).all();
  const counts = {};
  const re = /#([\wа-яА-ЯёЁ]+)/g;
  for (const r of rows) {
    let m; while ((m = re.exec(r.text)) !== null) { const tag = '#' + m[1]; counts[tag] = (counts[tag] || 0) + 1; }
  }
  res.json({ trends: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count })) });
});

app.use(express.static(ROOT_DIR, { maxAge: IS_PROD ? '1d' : 0, index: false, setHeaders(res, filePath) { if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
app.get('/', (req, res) => { const f = path.join(ROOT_DIR, 'index.html'); if (fs.existsSync(f)) return res.sendFile(f); res.status(404).send('Landing not found'); });
app.get('/app', (req, res) => res.redirect('/app/'));
app.get('/app/*', (req, res) => {
  const index = path.join(APP_DIR, 'index.html');
  if (fs.existsSync(index)) return res.sendFile(index);
  const fb = path.join(FRONTEND_DIR, 'index.html');
  if (fs.existsSync(fb)) return res.sendFile(fb);
  res.status(404).send('App not found');
});
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  const f = path.join(ROOT_DIR, 'index.html');
  if (fs.existsSync(f)) return res.sendFile(f);
  res.status(404).send('Not found');
});
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Internal server error' }); });

app.listen(PORT, () => {
  console.log(`\\n🚀 TEN API http://localhost:${PORT}`);
  console.log(`   App: http://localhost:${PORT}/app/`);
  console.log(`   Demo: ten_user / password123\\n`);
});
