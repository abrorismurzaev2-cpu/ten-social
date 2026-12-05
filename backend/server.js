/**
 * TEN Social — Production-ready lightweight backend
 * Uses Node.js built-in node:sqlite (Node 22+)
 * Put secrets in .env (see .env.example)
 */

require('dotenv').config();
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

// ---------- Schema ----------
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  handle        TEXT UNIQUE NOT NULL COLLATE NOCASE,
  email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  bio           TEXT DEFAULT '',
  avatar_color  TEXT DEFAULT '#1d9bf0',
  is_verified   INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id            TEXT PRIMARY KEY,
  author_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text          TEXT NOT NULL,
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

CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_follows_followee ON follows(followee_id);
`);

// ---------- Seed ----------
const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
if (userCount === 0) {
  const seedUsers = [
    { id: 'u_ten', handle: 'ten', email: 'ten@ten.social', name: 'TEN', color: '#000000', verified: 1, bio: 'Официальный аккаунт TEN. Свобода слова, скорость, прозрачность.' },
    { id: 'u_anna', handle: 'annasm', email: 'anna@example.com', name: 'Анна Смирнова', color: '#e0245e', verified: 1, bio: 'Frontend-разработчик. Пишу про код, дизайн и жизнь.' },
    { id: 'u_devops', handle: 'devopsguru', email: 'devops@example.com', name: 'DevOps Guru', color: '#17bf63', verified: 0, bio: 'Kubernetes, Kafka, мониторинг.' },
    { id: 'u_maria', handle: 'maria_k', email: 'maria@example.com', name: 'Мария Козлова', color: '#794bc4', verified: 0, bio: 'Дизайнер интерфейсов.' },
    { id: 'u_ai', handle: 'aidaily', email: 'ai@example.com', name: 'AI Daily', color: '#ffad1f', verified: 1, bio: 'Ежедневный дайджест новостей ИИ.' },
    { id: 'u_tech', handle: 'techinsider', email: 'tech@example.com', name: 'Tech Insider', color: '#1d9bf0', verified: 1, bio: 'Инсайды из мира технологий.' },
    { id: 'u_me', handle: 'ten_user', email: 'user@ten.social', name: 'TEN User', color: '#1d9bf0', verified: 0, bio: 'Строю будущее в TEN. Разработчик, мечтатель, человек.' },
  ];
  const hash = bcrypt.hashSync('password123', 10);
  const insertUser = db.prepare(`INSERT INTO users (id, handle, email, password_hash, display_name, bio, avatar_color, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const u of seedUsers) {
    insertUser.run(u.id, u.handle, u.email, hash, u.name, u.bio, u.color, u.verified);
  }

  const postsData = [
    { id: 'p1', author: 'u_ten', text: 'Добро пожаловать в TEN — новую социальную сеть.\n\nКороткие посты. Живые обсуждения. Прозрачные правила.\n\n#TENLaunch #нейросети', likes: 1240, reposts: 342, replies: 89 },
    { id: 'p2', author: 'u_anna', text: 'Начинаю вести дневник разработки TEN прямо здесь. Первая запись: выбрали Go + PostgreSQL + Redis для бэкенда. Гибридный fan-out — обязателен с первого дня. #TENLaunch', likes: 421, reposts: 87, replies: 23 },
    { id: 'p3', author: 'u_devops', text: 'Kubernetes, Kafka, Elasticsearch. Классика для соцсети. Главное — не забыть про мониторинг с первого дня. Prometheus + Grafana спасают. #WebDev', likes: 156, reposts: 34, replies: 12 },
    { id: 'p4', author: 'u_ai', text: 'Обзор недели в AI:\n\n• Новые модели для рекомендаций\n• Эмбеддинги вместо коллаборативной фильтрации\n• Мульти-таск ранжирование в проде\n\nПодробнее в треде ниже 🧵', likes: 892, reposts: 234, replies: 45 },
    { id: 'p5', author: 'u_tech', text: 'Инсайд: команды, которые строят соцсети, всё чаще отказываются от чистого push-подхода к лентам. Гибридный (push + pull) — новый стандарт для масштабируемых timeline.', likes: 234, reposts: 56, replies: 18 },
    { id: 'p6', author: 'u_maria', text: 'Пятничный вопрос: какой стек вы бы выбрали для нового соцмедиа-проекта в 2026? Голосуем в комментариях 👇\n\n#нейросети #WebDev', likes: 67, reposts: 12, replies: 34 },
  ];
  const insertPost = db.prepare(`INSERT INTO posts (id, author_id, text, like_count, repost_count, reply_count, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now', ?))`);
  postsData.forEach((p, i) => {
    insertPost.run(p.id, p.author, p.text, p.likes, p.reposts, p.replies, `-${(i + 1) * 15} minutes`);
  });

  const follows = [
    ['u_me', 'u_anna'], ['u_me', 'u_devops'], ['u_me', 'u_maria'], ['u_me', 'u_ai'],
    ['u_anna', 'u_ten'], ['u_devops', 'u_ten'],
  ];
  const insertFollow = db.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)');
  follows.forEach(([a, b]) => insertFollow.run(a, b));

  console.log('✓ Seeded demo users (password for all: password123) and posts.');
}

// ---------- App ----------
const app = express();

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(morgan(IS_PROD ? 'combined' : 'dev'));
app.use(cors({
  origin: process.env.CORS_ORIGIN === 'true' ? true : (process.env.CORS_ORIGIN || true),
  credentials: true,
}));
app.use(express.json({ limit: '32kb' }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many auth attempts, try later' },
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

function signToken(user) {
  return jwt.sign({ sub: user.id, handle: user.handle }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET);
    const user = db.prepare('SELECT id, handle, display_name, bio, avatar_color, is_verified, created_at FROM users WHERE id = ?').get(payload.sub);
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function optionalAuth(req, res, next) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7), JWT_SECRET);
      req.user = db.prepare('SELECT id, handle, display_name, bio, avatar_color, is_verified FROM users WHERE id = ?').get(payload.sub);
    } catch { /* ignore */ }
  }
  next();
}

function sanitizeText(t) {
  if (typeof t !== 'string') return '';
  return t.slice(0, 4000).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

// ---------- Routes ----------
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'TEN API', time: new Date().toISOString() });
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const { handle, email, password, displayName } = req.body || {};
  if (!handle || !email || !password || !displayName) {
    return res.status(400).json({ error: 'handle, email, password, displayName required' });
  }
  if (!/^[a-zA-Z0-9_]{3,15}$/.test(handle)) {
    return res.status(400).json({ error: 'handle must be 3-15 chars: letters, numbers, underscore' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'password must be at least 8 characters' });
  }
  const id = 'u_' + uuidv4().replace(/-/g, '').slice(0, 12);
  const hash = bcrypt.hashSync(password, 12);
  try {
    db.prepare(`INSERT INTO users (id, handle, email, password_hash, display_name) VALUES (?, ?, ?, ?, ?)`)
      .run(id, handle.toLowerCase(), email.toLowerCase(), hash, sanitizeText(displayName).slice(0, 50));
    const user = db.prepare('SELECT id, handle, display_name, bio, avatar_color, is_verified FROM users WHERE id = ?').get(id);
    const token = signToken(user);
    res.status(201).json({ user, token });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'handle or email already taken' });
    }
    console.error(e);
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { login, password } = req.body || {};
  if (!login || !password) return res.status(400).json({ error: 'login and password required' });
  const user = db.prepare(`
    SELECT id, handle, email, password_hash, display_name, bio, avatar_color, is_verified
    FROM users WHERE handle = ? OR email = ?
  `).get(login.toLowerCase(), login.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const { password_hash, ...safe } = user;
  const token = signToken(safe);
  res.json({ user: safe, token });
});

app.get('/api/me', authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/posts', optionalAuth, apiLimiter, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 30, 50);
  const offset = parseInt(req.query.offset) || 0;
  const feed = req.query.feed;

  let rows;
  if (feed === 'following' && req.user) {
    rows = db.prepare(`
      SELECT p.*, u.handle, u.display_name, u.avatar_color, u.is_verified
      FROM posts p
      JOIN users u ON u.id = p.author_id
      WHERE p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ?)
         OR p.author_id = ?
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, req.user.id, limit, offset);
  } else {
    rows = db.prepare(`
      SELECT p.*, u.handle, u.display_name, u.avatar_color, u.is_verified
      FROM posts p
      JOIN users u ON u.id = p.author_id
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  }

  let likedSet = new Set();
  let bookmarkedSet = new Set();
  if (req.user) {
    const liked = db.prepare('SELECT post_id FROM likes WHERE user_id = ?').all(req.user.id);
    likedSet = new Set(liked.map(r => r.post_id));
    const bms = db.prepare('SELECT post_id FROM bookmarks WHERE user_id = ?').all(req.user.id);
    bookmarkedSet = new Set(bms.map(r => r.post_id));
  }

  const posts = rows.map(r => ({
    id: r.id,
    text: r.text,
    created_at: r.created_at,
    like_count: r.like_count,
    repost_count: r.repost_count,
    reply_count: r.reply_count,
    liked: likedSet.has(r.id),
    bookmarked: bookmarkedSet.has(r.id),
    author: {
      id: r.author_id,
      handle: r.handle,
      display_name: r.display_name,
      avatar_color: r.avatar_color,
      is_verified: !!r.is_verified,
    },
  }));

  res.json({ posts });
});

app.post('/api/posts', authMiddleware, apiLimiter, (req, res) => {
  const text = sanitizeText(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'text required' });
  if (text.length > 280) return res.status(400).json({ error: 'max 280 characters for regular posts' });

  const id = 'p_' + uuidv4().replace(/-/g, '').slice(0, 16);
  db.prepare('INSERT INTO posts (id, author_id, text) VALUES (?, ?, ?)').run(id, req.user.id, text);

  const post = db.prepare(`
    SELECT p.*, u.handle, u.display_name, u.avatar_color, u.is_verified
    FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?
  `).get(id);

  res.status(201).json({
    post: {
      id: post.id,
      text: post.text,
      created_at: post.created_at,
      like_count: 0,
      repost_count: 0,
      reply_count: 0,
      liked: false,
      bookmarked: false,
      author: {
        id: post.author_id,
        handle: post.handle,
        display_name: post.display_name,
        avatar_color: post.avatar_color,
        is_verified: !!post.is_verified,
      },
    },
  });
});

app.post('/api/posts/:id/like', authMiddleware, apiLimiter, (req, res) => {
  const postId = req.params.id;
  const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!exists) return res.status(404).json({ error: 'Post not found' });

  const already = db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(req.user.id, postId);
  if (already) {
    db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, postId);
    db.prepare('UPDATE posts SET like_count = MAX(0, like_count - 1) WHERE id = ?').run(postId);
    return res.json({ liked: false });
  }
  db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?, ?)').run(req.user.id, postId);
  db.prepare('UPDATE posts SET like_count = like_count + 1 WHERE id = ?').run(postId);
  res.json({ liked: true });
});

app.post('/api/posts/:id/bookmark', authMiddleware, apiLimiter, (req, res) => {
  const postId = req.params.id;
  const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!exists) return res.status(404).json({ error: 'Post not found' });

  const already = db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?').get(req.user.id, postId);
  if (already) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?').run(req.user.id, postId);
    return res.json({ bookmarked: false });
  }
  db.prepare('INSERT INTO bookmarks (user_id, post_id) VALUES (?, ?)').run(req.user.id, postId);
  res.json({ bookmarked: true });
});

app.get('/api/users/:handle', optionalAuth, (req, res) => {
  const u = db.prepare(`
    SELECT id, handle, display_name, bio, avatar_color, is_verified, created_at
    FROM users WHERE handle = ?
  `).get(req.params.handle.toLowerCase());
  if (!u) return res.status(404).json({ error: 'User not found' });

  const following = db.prepare('SELECT COUNT(*) as c FROM follows WHERE follower_id = ?').get(u.id).c;
  const followers = db.prepare('SELECT COUNT(*) as c FROM follows WHERE followee_id = ?').get(u.id).c;
  let isFollowing = false;
  if (req.user) {
    isFollowing = !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, u.id);
  }
  res.json({
    user: { ...u, is_verified: !!u.is_verified, following, followers, is_following: isFollowing },
  });
});

app.post('/api/users/:handle/follow', authMiddleware, apiLimiter, (req, res) => {
  const target = db.prepare('SELECT id FROM users WHERE handle = ?').get(req.params.handle.toLowerCase());
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Cannot follow yourself' });

  const already = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, target.id);
  if (already) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(req.user.id, target.id);
    return res.json({ following: false });
  }
  db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)').run(req.user.id, target.id);
  res.json({ following: true });
});

app.get('/api/trends', apiLimiter, (req, res) => {
  const rows = db.prepare(`SELECT text FROM posts WHERE created_at > datetime('now', '-2 days') LIMIT 500`).all();
  const counts = {};
  const re = /#([\wа-яА-ЯёЁ]+)/g;
  for (const r of rows) {
    let m;
    while ((m = re.exec(r.text)) !== null) {
      const tag = '#' + m[1];
      counts[tag] = (counts[tag] || 0) + 1;
    }
  }
  const trends = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count: `${count} постов`, cat: 'В тренде' }));
  res.json({ trends });
});

// Static: landing + app SPA
app.use(express.static(ROOT_DIR, {
  maxAge: IS_PROD ? '1d' : 0,
  index: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// Landing
app.get('/', (req, res) => {
  const landing = path.join(ROOT_DIR, 'index.html');
  if (fs.existsSync(landing)) return res.sendFile(landing);
  res.status(404).send('Landing not found');
});

// App SPA
app.get('/app', (req, res) => res.redirect('/app/'));
app.get('/app/*', (req, res) => {
  const index = path.join(APP_DIR, 'index.html');
  if (fs.existsSync(index)) return res.sendFile(index);
  // fallback to frontend/
  const fb = path.join(FRONTEND_DIR, 'index.html');
  if (fs.existsSync(fb)) return res.sendFile(fb);
  res.status(404).send('App not found');
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  const landing = path.join(ROOT_DIR, 'index.html');
  if (fs.existsSync(landing)) return res.sendFile(landing);
  res.status(404).send('Not found');
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`\n🚀 TEN API listening on http://localhost:${PORT}`);
  console.log(`   Frontend:  http://localhost:${PORT}/`);
  console.log(`   Health:    http://localhost:${PORT}/api/health`);
  console.log(`   Demo login: handle=ten_user  /  password=password123`);
  console.log(`   JWT secret starts with: ${JWT_SECRET.slice(0, 12)}...\n`);
});
