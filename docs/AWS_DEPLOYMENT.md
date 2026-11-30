# TeleMind — Pre-Deploy Docker & AWS EC2 Guide

This guide covers TeleMind's 3-service pre-deploy Docker stack (`redis`, `backend`, `frontend`) connected to **Supabase PostgreSQL (`pgvector`)**. Reverse proxy (**Nginx**), CI/CD (**Jenkins**), and rate limiting can be layered on after the core application is deployed and verified.

---

## 1. Architecture (Pre-Deploy Stage)

```text
Host / EC2 Public Ports: 3000 (Frontend) & 3060 (Backend /api/v1)
        │
        ├──► frontend:3000 (Next.js 16 Standalone)
        └──► backend:3060  (NestJS 10 + Chromium)
                  ├──► redis:6379 (private Docker network only)
                  └──► External Supabase PostgreSQL (Tokyo Session Pooler, TLS)
```

- **Private Redis**: `redis` is never published on host ports; it is reachable only on `telemind_internal`.
- **Non-root containers**: `backend` (`telemind:1001`) and `frontend` (`nextjs:1001`) run as unprivileged users, with `tini` as PID 1 on `backend`.

---

## 2. Environment Variables (`.env.production`)

```bash
cp .env.production.example .env.production
chmod 600 .env.production
```

| Variable | Purpose | Value |
| --- | --- | --- |
| `NODE_ENV` | Runtime mode | `production` |
| `PORT` | Backend port | `3060` |
| `CORS_ORIGIN` | Allowed browser origins | `http://localhost:3000` (local) or `http://<EC2_PUBLIC_IP>:3000` (before Nginx) |
| `NEXT_PUBLIC_API_URL` | Frontend build-time API URL | `http://localhost:3060/api/v1` (local) or `http://<EC2_PUBLIC_IP>:3060/api/v1` (before Nginx) |
| `DATABASE_URL` | Supabase Tokyo Session Pooler | `postgresql://postgres.lqjziavkuiyznfzpwsbb:<PASSWORD>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require` |
| `DIRECT_URL` | Prisma migration connection | Same Tokyo Session Pooler URL (or direct IPv6 host if IPv6 is enabled) |
| `REDIS_PASSWORD` | Redis `requirepass` secret | `openssl rand -hex 32` |
| `JWT_SECRET` | JWT signing secret | Minimum 32 chars (`openssl rand -hex 32`) |
| `DATA_ENCRYPTION_KEY` | AES-256-GCM token encryption | Minimum 32 chars, distinct from `JWT_SECRET` |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | AI provider keys | Your live API keys |

---

## 3. Commands

- **Validate Compose**:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
  ```
- **Build images**:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml build
  ```
- **Apply Prisma migrations**:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml run --rm --no-deps backend npx prisma migrate deploy
  ```
- **Start stack**:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml up -d
  ```
- **Verify health**:
  ```bash
  curl -i http://localhost:3060/api/v1/health
  curl -I http://localhost:3000/
  ```
- **Stop safely (preserves volumes)**:
  ```bash
  docker compose --env-file .env.production -f docker-compose.prod.yml down
  ```

---

## 4. Persistent Volumes

- `telemind_prod_redis_data` -> `/data`
- `telemind_prod_whatsapp_session` -> `/app/.wwebjs_auth`
- `telemind_prod_uploads_data` -> `/app/storage/uploads`

Never run `docker compose down -v` in production unless you intend to delete Redis queues, WhatsApp sessions, and uploaded files.
