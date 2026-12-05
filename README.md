# TEN — Social Network

<p align="center">
  <strong>Микроблогинг реального времени · Open Source · Production-ready MVP</strong>
</p>

<p align="center">
  <a href="https://github.com/abrorismurzaev2-cpu/ten-social">GitHub</a> ·
  <a href="#быстрый-старт">Быстрый старт</a> ·
  <a href="#архитектура">Архитектура</a>
</p>

---

**TEN** — готовая к запуску социальная сеть в стиле X (Twitter): короткий формат, прозрачные правила, гибридный fan-out, современный UI.

Идеально подходит как:
- основа для своего продукта / стартапа
- портфолио full-stack проекта
- учебный пример масштабируемого микроблогинга

## Что внутри

| Слой | Технологии |
|------|------------|
| **Landing** | Профессиональная посадочная страница |
| **Frontend** | Vanilla JS SPA, тёмная/светлая тема, mobile glass nav, анимации |
| **Backend** | Node.js 22+ (built-in SQLite), Express, JWT, bcrypt, Helmet, rate-limit |
| **Инфра** | Docker Compose, `.env` конфигурация |

### Функции

- Регистрация / логин (JWT)
- Лента «Для вас» и «Подписки»
- Посты (280 символов), лайки, репосты, закладки
- Подписки, профили, тренды по хэштегам
- Уведомления, сообщения (UI), Spaces (UI)
- Локальное сохранение состояния + API
- Адаптив под мобильные

## Быстрый старт

**Требования:** Node.js ≥ 22

```bash
git clone https://github.com/abrorismurzaev2-cpu/ten-social.git
cd ten-social/backend
cp .env.example .env
# Укажите JWT_SECRET=длинная_случайная_строка
npm install
npm start
```

Откройте:
- Приложение: http://localhost:3000/app/
- Landing: http://localhost:3000/
- API health: http://localhost:3000/api/health

**Демо-аккаунт:** `ten_user` / `password123`

### Docker

```bash
export JWT_SECRET="your-long-random-secret"
docker compose up
```

## Структура

```
ten-social/
├── index.html              # Landing page
├── app/index.html          # SPA приложения
├── frontend/               # (legacy copy)
├── backend/
│   ├── server.js           # API + static
│   ├── package.json
│   └── .env.example
├── docker-compose.yml
└── README.md
```

## API (кратко)

| Метод | Путь | Описание |
|-------|------|----------|
| POST | `/api/auth/register` | Регистрация |
| POST | `/api/auth/login` | Логин → JWT |
| GET | `/api/posts` | Лента |
| POST | `/api/posts` | Создать пост |
| POST | `/api/posts/:id/like` | Лайк |
| POST | `/api/posts/:id/bookmark` | Закладка |
| GET | `/api/users/:handle` | Профиль |
| POST | `/api/users/:handle/follow` | Подписка |
| GET | `/api/trends` | Тренды |

## Архитектура (путь к масштабу)

Текущий MVP использует SQLite и in-process логику. В коде и документации заложен переход:

1. **PostgreSQL** — основная OLTP
2. **Redis** — timeline sorted sets, кэш, pub/sub
3. **Kafka** — event bus для fan-out, поиска, аналитики
4. **Гибридный fan-out** — push для обычных авторов, pull для celebrities
5. **WebSocket gateway** — real-time уведомления и live-лента

## Безопасность

- Helmet (security headers)
- express-rate-limit
- bcrypt (12 rounds)
- JWT с настраиваемым TTL
- Санитизация текста
- Prepared statements (нет SQL-инъекций)
- CORS настраивается через `.env`

## Лицензия

MIT — используйте свободно в коммерческих и некоммерческих проектах.

---

<p align="center">
  Сделано с фокусом на скорость, прозрачность и масштабируемость.
</p>
