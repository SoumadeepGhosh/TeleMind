# TeleMind — AWS Production Deployment & Architecture Master Plan

> **Document Type:** Read-Only Audit, Architecture Review & End-to-End AWS Deployment Handbook  
> **Project:** TeleMind (`telemind` v0.1.0-alpha.0)  
> **Target:** Backend-Only Independent AWS EC2 Deployment (Phase A) → Future Next.js Frontend (Phase B) → Multi-Tenant SaaS (Phase C)  
> **Audit Date:** 2026-12-17  

---

## Table of Contents

- [01. Executive Summary](#01-executive-summary)
- [02. Current Project Status](#02-current-project-status)
- [03. Actual Current Architecture](#03-actual-current-architecture)
- [04. Complete Repository Audit](#04-complete-repository-audit)
- [05. Technology and Dependency Inventory](#05-technology-and-dependency-inventory)
- [06. Folder Structure Review](#06-folder-structure-review)
- [07. Environment Variable Audit](#07-environment-variable-audit)
- [08. Proposed Production Environment Template](#08-proposed-production-environment-template)
- [09. Application Security Audit](#09-application-security-audit)
- [10. Docker Readiness Report](#10-docker-readiness-report)
- [11. Proposed Docker Configuration](#11-proposed-docker-configuration)
- [12. Nginx Readiness Report](#12-nginx-readiness-report)
- [13. Proposed Nginx Configuration](#13-proposed-nginx-configuration)
- [14. Database Readiness Report](#14-database-readiness-report)
- [15. Redis Readiness Report](#15-redis-readiness-report)
- [16. Telegram Readiness Report](#16-telegram-readiness-report)
- [17. WhatsApp Readiness Report](#17-whatsapp-readiness-report)
- [18. GitHub First-Push Checklist](#18-github-first-push-checklist)
- [19. AWS Infrastructure Recommendation](#19-aws-infrastructure-recommendation)
- [20. AWS Free Tier Eligibility](#20-aws-free-tier-eligibility)
- [21. AWS Cost Estimation](#21-aws-cost-estimation)
- [22. EC2 Resource Estimation](#22-ec2-resource-estimation)
- [23. AWS Security Group Configuration](#23-aws-security-group-configuration)
- [24. Backend-Only Deployment Architecture](#24-backend-only-deployment-architecture)
- [25. Complete Step-by-Step Deployment Guide (Phases 01–68)](#25-complete-step-by-step-deployment-guide-phases-0168)
- [26. Domain and HTTPS Configuration](#26-domain-and-https-configuration)
- [27. Rate Limiting Strategy](#27-rate-limiting-strategy)
- [28. Testing and Verification Plan](#28-testing-and-verification-plan)
- [29. Troubleshooting Guide](#29-troubleshooting-guide)
- [30. Monitoring and Logging](#30-monitoring-and-logging)
- [31. Backup and Disaster Recovery](#31-backup-and-disaster-recovery)
- [32. Application Update Procedure](#32-application-update-procedure)
- [33. Application Rollback Procedure](#33-application-rollback-procedure)
- [34. CI/CD Implementation Plan](#34-cicd-implementation-plan)
- [35. Future Frontend Integration Strategy](#35-future-frontend-integration-strategy)
- [36. Future API Requirements](#36-future-api-requirements)
- [37. Future Full-Stack Deployment Strategy](#37-future-full-stack-deployment-strategy)
- [38. Architecture Diagrams](#38-architecture-diagrams)
- [39. Prioritized Implementation Checklist](#39-prioritized-implementation-checklist)
- [40. Final Deployment Readiness Report](#40-final-deployment-readiness-report)

---

## 01. Executive Summary

TeleMind is a **NestJS 10 + TypeScript** conversational AI backend using **Prisma ORM (PostgreSQL + pgvector)**, **Redis + BullMQ**, **Telegraf (Telegram)**, **whatsapp-web.js + Puppeteer/Chromium (WhatsApp)**, **Groq (`openai/gpt-oss-120b` + Whisper)**, and **Google Gemini (`gemini-3.5-flash`)**.

**Current Readiness Verdict: `CONDITIONALLY READY`**

The core NestJS application compiles (`nest build` = 0 errors), lints cleanly (`eslint` = 0 errors, 10 warnings), and runs locally against Dockerized PostgreSQL (`pgvector`) and Redis. However, **before deploying to AWS EC2**, several critical blockers (`P0`) and public-access security items (`P1`) must be resolved:

1. **Docker Compose Production Gap (`P0-01`):** `docker-compose.yml` only defines `postgres` and `redis` — there is no `backend` service for production deployment, and `Dockerfile` does not include a `docker-compose.prod.yml` with persistent volumes (`whatsapp_auth`, `redis_data`) or log rotation.
2. **Prisma Migration Drift (`P0-02`):** Local database changes were applied with `prisma db push --accept-data-loss`, and `Dockerfile` runs `node dist/main.js` without running `prisma migrate deploy`. Fresh production databases will fail on boot unless migrations are reconciled and applied.
3. **Git Working Tree & History Hygiene (`P0-03`):** `git status` shows hundreds of previously tracked `.wwebjs_auth_*` session/cache files, `frontend/`, and `docs/` marked deleted (`D`) in the working tree, and `origin` already has commits (`3ac6576` on `main`). These must be cleanly committed/cleaned before pushing or cloning on EC2.
4. **Chromium / Puppeteer RAM on EC2 (`P0-04`):** Running NestJS + Chromium (WhatsApp Web) + Redis on a 1 GB RAM `t3.micro` risks OOM crashes without swap and strict memory limits; `t3.small` (2 GB RAM) + 2 GB swap is strongly recommended for pilot stability.
5. **No Nginx Reverse Proxy or Rate Limiting (`P1-01`, `P1-02`):** Host-installed Ubuntu Nginx with loopback-bound backend (`127.0.0.1:3060`), Let's Encrypt HTTPS, and IP/endpoint rate limiting must be configured before public exposure.

---

## 02. Current Project Status

| Area | Verified Current State |
| :--- | :--- |
| **Application Runtime** | Backend-only NestJS 10 (`src/main.ts`) listening on port `3060` with prefix `/api/v1` (excluding `/health`, `/admin/queues`). |
| **Frontend** | Removed (`frontend/` directory deleted from workspace; `useStaticAssets` removed from `src/main.ts`). |
| **Database** | Local Docker `pgvector/pgvector:pg16` (`telemind-postgres`) with 15+ Prisma models; migrations in `prisma/migrations/` (3 folders) + recent `db push` sync. |
| **Redis / Queues** | Local Docker `redis:7-alpine` (`telemind-redis`) powering BullMQ `document-processing` queue and Bull-Board (`/admin/queues`). |
| **Telegram** | `TelegramService` (`telegraf` v4.16.3) using **long polling**; supports `TELEGRAM_BOT_TOKEN` from `.env` + DB-stored encrypted tokens. |
| **WhatsApp** | `WhatsappService` (`whatsapp-web.js` v1.34.8) using `LocalAuth` (`./.wwebjs_auth`), Puppeteer + Chromium/Edge, and terminal QR (`qrcode-terminal`). |
| **AI Providers** | `AiService` using Groq (`openai/gpt-oss-120b` + `whisper-large-v3-turbo`) primary, Gemini (`gemini-3.5-flash`) fallback, local 768-dim embedding fallback, Edge-TTS / Google TTS. |
| **Git State** | Branch `main`; remote `origin` = `https://github.com/SoumadeepGhosh/TeleMind.git`; uncommitted deletions & modifications in working tree. |
| **Tests** | `jest --passWithNoTests` finds **0 test files** (`No tests found`). |

---

## 03. Actual Current Architecture

TeleMind is structured as a modular NestJS monolith with 9 feature/core modules:

- **`ConfigModule` (`src/config/`)**: Loads `.env` via `dotenv.config()` and exposes `ConfigService`. Validates `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `DATABASE_URL`, and `DIRECT_URL` in `production`.
- **`DatabaseModule` (`src/modules/database/`)**: `PrismaService` extends `PrismaClient`, retries DB connection 3 times on boot, and seeds default admin user, default `Organization` (`slug: 'default'`), default `KnowledgeBase` (`slug: 'default'`), and initial `AuditLog`.
- **`AuthModule` (`src/modules/auth/`)**: Email/password registration & login (`scrypt` + `timingSafeEqual`), 8-hour JWT (`JwtModule`), multi-organization `Membership` (`OWNER`, `ADMIN`, `AGENT`), organization switching.
- **`IntegrationsModule` (`src/modules/integrations/`)**: Workspace-scoped Telegram bot token encryption (`AES-256-GCM` in `credential-vault.ts`) and shared WhatsApp demo claiming/QR API.
- **`TelegramModule` (`src/modules/telegram/`)**: Long-polling `Telegraf` bots per organization + fallback to `TELEGRAM_BOT_TOKEN` env var for the default organization.
- **`WhatsappModule` (`src/modules/whatsapp/`)**: Single `whatsapp-web.js` `Client` with `LocalAuth` (`./.wwebjs_auth`), terminal QR output, `GET /api/v1/whatsapp/qr` HTML page (JWT-protected), and Markdown-to-WhatsApp formatter + 3500-char splitter.
- **`AiModule` (`src/modules/ai/`)**: Groq Chat Completions (`fetch`), Gemini `@google/generative-ai`, Groq Whisper transcription, `@andresaya/edge-tts` / `google-tts-api`, and 768-dim local semantic vector fallback.
- **`RagModule` (`src/modules/rag/`)**: `RagService` (chunking, PDF/TXT/MD/CSV/JSON extraction, `pgvector` cosine similarity search `<=>`, RAG Q&A) and `StudyService` (PDFKit master study guide generation).
- **`QueueModule` (`src/modules/queue/`)**: BullMQ `document-processing` queue (`DocumentProcessor`) + Bull-Board dashboard at `/admin/queues`.
- **`HealthController` (`src/modules/health/`)**: `GET /health` executing `SELECT 1` via Prisma.

---

## 04. Complete Repository Audit

| Issue ID | File Path & Line | Current Implementation | Identified Problem | Why It Matters | Recommended Solution | Priority | Effort | Blocks Deploy? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P0-01** | `docker-compose.yml` (L1–59) | Only `postgres` and `redis` services exist. | No `backend` service for production; `docker-compose.prod.yml` was removed. | Cannot run the NestJS app + Redis + volumes as a reproducible Compose stack on EC2. | Create `docker-compose.prod.yml` with `backend` (loopback `127.0.0.1:3060:3060`), `redis`, named volumes (`whatsapp_auth`, `redis_data`), and log rotation. | **P0** | 1 hr | **Yes** |
| **P0-02** | `Dockerfile` (L38), `prisma/migrations/` | `CMD ["node", "dist/main.js"]`; local DB used `db push`. | Migrations are not run on container start and local DB has `db push` drift. | Fresh production DB (Supabase/RDS/Docker) will fail with missing tables/columns. | Reconcile Prisma migrations cleanly and run `npx prisma migrate deploy` before starting `node dist/main.js` (via entrypoint or pre-deploy step). | **P0** | 1 hr | **Yes** |
| **P0-03** | `.git` / working tree | Deleted `.wwebjs_auth_*` tracked files and `frontend/` uncommitted. | Previously committed browser session files exist in Git history and working tree is dirty. | Cloning on EC2 before committing/cleaning breaks deployment parity and risks session bloat. | Clean staging, commit deletions, and ensure `.wwebjs_auth*` stays ignored. | **P0** | 30 min | **Yes** |
| **P0-04** | `src/modules/whatsapp/whatsapp.service.ts` (L239–258) | Launches Chromium headless without EC2 swap/memory planning. | Chromium + Node + Redis can exceed 1 GB RAM (`t3.micro`) and trigger OOM kills. | WhatsApp disconnects or container crashes under load or PDF processing. | Use `t3.small` (2 GB RAM) + 2 GB swap + Docker `mem_limit: 1200m` and `--max-old-space-size=640`. | **P0** | 30 min | **Yes** |
| **P0-05** | `src/modules/whatsapp/whatsapp.service.ts` (L222) | `new LocalAuth({ dataPath: './.wwebjs_auth' })` | If container restarts without a persistent volume at `/app/.wwebjs_auth`, WhatsApp session is lost. | Users must re-scan QR after every deploy or EC2 reboot. | Mount persistent Docker volume `whatsapp_auth:/app/.wwebjs_auth` owned by `telemind:1001`. | **P0** | 15 min | **Yes** |
| **P1-01** | Host / Infrastructure | No Nginx config in repository. | Backend port `3060` would be exposed directly without TLS or reverse proxy. | Exposes plain HTTP traffic, JWTs, and lacks HTTPS/header hardening. | Install Nginx on Ubuntu host, bind backend to `127.0.0.1:3060`, and configure HTTPS via Certbot. | **P1** | 1.5 hr | **No (before public)** |
| **P1-02** | `src/main.ts` (L19–57) | No rate limiting middleware (`@nestjs/throttler` or `express-rate-limit`). | Auth (`/auth/login`, `/auth/register`) and AI endpoints are unprotected against brute-force/abuse. | Attackers can brute-force passwords or exhaust Groq/Gemini API quotas. | Add Nginx `limit_req_zone` + `@nestjs/throttler` on `/auth/*` and `/knowledge/ask`. | **P1** | 1 hr | **No (before public)** |
| **P1-03** | `src/main.ts` (L19–49) | `app.use('/admin/queues', ...)` checks Basic Auth only if `NODE_ENV === 'production'`. | In non-production `NODE_ENV`, `/admin/queues` is completely unauthenticated; no `trust proxy` set. | Queue job payloads/metadata exposed if `NODE_ENV` is misconfigured; `req.ip` wrong behind Nginx. | Set `app.set('trust proxy', 1)` and enforce Basic Auth or restrict `/admin/queues` in Nginx to `127.0.0.1`/SSH tunnel. | **P1** | 30 min | **No (before public)** |
| **P1-04** | `src/config/config.service.ts` (L12, L23) | `jwtSecret` defaults to `'default-secret-change-in-production'`; `redisUrl` defaults to `redis://localhost:6379`. | `ConfigService` only checks `JWT_SECRET` in `production`; `QueueModule` reads `REDIS_HOST`/`REDIS_URL` separately. | Risk of weak secret in non-prod or split config logic between `ConfigService` and `QueueModule`. | Unify Redis config in `ConfigService` and validate `TELEGRAM_BOT_TOKEN` / AI keys cleanly on startup. | **P1** | 45 min | **No** |
| **P1-05** | `src/modules/whatsapp/whatsapp.service.ts` (L246–248) | Puppeteer launches with `--no-sandbox`, `--disable-setuid-sandbox`, `bypassCSP: true`. | Disables Chromium OS sandbox inside Docker. | Acceptable only inside a non-root (`telemind:1001`) single-purpose container when kernel user-namespaces are unavailable, but increases browser exploit surface. | Keep container non-root (`USER telemind`), drop Linux capabilities (`cap_drop: [ALL]`), and consider `seccomp` or WhatsApp Cloud API long-term. | **P1** | 30 min | **No** |
| **P1-06** | `src/modules/ai/ai.service.ts` (L33) | `private readonly chatHistories = new Map<string, ChatMessage[]>()` | Unbounded in-memory `Map` of chat histories. | Long-running server with many users will slowly leak RAM; histories are lost on restart. | Add an LRU cap (e.g., max 500 chats / TTL eviction) or move chat history to Redis/PostgreSQL. | **P1** | 1 hr | **No** |
| **P2-01** | `src/modules/whatsapp/whatsapp.service.ts` (L17–22) | Single `client: Client` and single `organizationId` (`WHATSAPP_DEMO`). | Architecture only supports **one** WhatsApp session globally. | Blocks Phase C multi-user WhatsApp connections from frontend. | Refactor to a `Map<string, Client>` keyed by `organizationId` with per-org `LocalAuth({ clientId: organizationId })` (or migrate to WhatsApp Cloud API). | **P2** | 1–2 days | **No (future)** |
| **P2-02** | `src/modules/auth/auth.module.ts` (L16) | JWT `expiresIn: '8h'`, no refresh tokens, no logout revocation. | Users are logged out every 8 hours with no seamless refresh flow. | Poor UX for a ChatGPT-style Next.js frontend. | Add refresh token rotation (HTTP-only `Secure` cookie or DB-backed refresh tokens) + `/auth/refresh` and `/auth/logout`. | **P2** | 4–6 hr | **No (future)** |
| **P2-03** | `src/modules/ai/ai.service.ts` & `knowledge.controller.ts` | No SSE / WebSocket streaming endpoints; no `/conversations` CRUD endpoints. | Frontend cannot stream token-by-token AI responses or list sidebar chat threads. | Required for ChatGPT-style UI. | Add `Conversation` + `Message` APIs and SSE (`@Sse()`) streaming endpoint. | **P2** | 1–2 days | **No (future)** |
| **P2-04** | `src/modules/whatsapp/whatsapp.service.ts` (L18) & `telegram.service.ts` (L18) | `userStates = new Map<string, ...>()` | In-memory pending action state is not cleaned up on expiry unless overwritten. | Minor memory growth over months. | Add periodic TTL cleanup or store pending state in Redis. | **P2** | 30 min | **No** |
| **P3-01** | `test/` | `0` unit/e2e test files exist (`jest --passWithNoTests`). | Zero automated regression coverage. | Risky upgrades and CI/CD pipelines. | Add unit tests for `AuthService`, `ConfigService`, `WhatsappService.formatForWhatsapp`, and `RagService`. | **P3** | 1–2 days | **No** |
| **P3-02** | `src/modules/telegram/telegram.service.ts` (L69) | Uses Telegraf long polling (`bot.launch`). | Polling holds open outbound HTTPS connections per bot; horizontal scaling is harder. | Fine for Phase A/B single EC2; for multi-instance scaling, webhooks are cleaner. | Switch to webhooks behind Nginx (`POST /api/v1/telegram/webhook/:orgId`) in Phase C if scaling horizontally. | **P3** | 4 hr | **No** |

---

## 05. Technology and Dependency Inventory

Verified from `package.json` (`pnpm@12.15.0`, `pnpm-lock.yaml`, `Dockerfile`):

| Category | Package / Tool | Version (from `package.json`) | Purpose | Production Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Runtime** | Node.js | `22-bookworm-slim` (Docker) / `v24` (local) | Application runtime | Pin Docker runtime to Node 22 LTS |
| **Package Manager** | pnpm | `12.15.0` | Dependency management | `pnpm-workspace.yaml` handles `allowBuilds` & security `overrides` |
| **Framework** | `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` | `^10.4.22` | REST API, DI, Express adapter | Mature, stable |
| **ORM / DB** | `prisma`, `@prisma/client`, `pg` | `^5.22.0` / `^8.23.1` | PostgreSQL + `pgvector` ORM | Requires `openssl` in Docker image |
| **Queue / Cache** | `bullmq`, `@nestjs/bullmq`, `@bull-board/*` | `^5.81.5` / `^10.2.3` / `^9.13.1` | Async document indexing queue | Requires Redis 7+ (`noeviction`) |
| **Auth / Security** | `@nestjs/jwt`, `passport-jwt`, `helmet`, `class-validator` | `^10.2.0` / `^4.0.1` / `^8.3.0` / `^0.14.4` | JWT auth, security headers, DTO validation | `scrypt` used natively via Node `crypto` |
| **Telegram** | `telegraf` | `^4.16.3` | Telegram Bot API (polling) | No inbound port required |
| **WhatsApp** | `whatsapp-web.js`, `qrcode`, `qrcode-terminal` | `^1.34.8` / `^1.5.4` / `^0.12.0` | WhatsApp Web automation + QR | Bundles Puppeteer; Docker skips Chromium download and uses `/usr/bin/chromium` |
| **AI & Media** | `@google/generative-ai`, `@andresaya/edge-tts`, `google-tts-api`, `pdf-parse`, `pdfkit` | `^0.24.1` / `^1.9.1` / `^2.0.2` / `^1.1.4` / `^0.20.2` | Gemini, TTS, PDF parsing & generation | Groq called via native `fetch` |
| **Logging** | `pino`, `pino-pretty` | `^9.14.0` / `^13.2.0` | Installed in `package.json` | Currently NestJS default `Logger` is used; `pino` is unused |

---

## 06. Folder Structure Review

Current root structure (`d:\TeleMind`):

```text
TeleMind/
├── prisma/
│   ├── migrations/          # 3 SQL migrations (superbase_migration, saas_workspaces, workspace_integrations)
│   └── schema.prisma        # 306 lines, pgvector + uuid-ossp + pg_trgm
├── src/
│   ├── common/              # Shared exports
│   ├── config/              # ConfigModule & ConfigService
│   ├── modules/
│   │   ├── ai/              # Groq, Gemini, Whisper, TTS, local vector fallback
│   │   ├── auth/            # Register, login, JWT, multi-org memberships
│   │   ├── database/        # PrismaService + default seeding
│   │   ├── health/          # GET /health
│   │   ├── integrations/    # AES-256-GCM vault + Telegram/WhatsApp integration API
│   │   ├── queue/           # BullMQ document-processing worker + Bull-Board
│   │   ├── rag/             # RagService (pgvector) + StudyService (PDFKit)
│   │   ├── telegram/        # Telegraf polling bots
│   │   └── whatsapp/        # whatsapp-web.js client + terminal/HTML QR
│   ├── app.module.ts
│   └── main.ts
├── .dockerignore
├── .env                     # Local secrets (gitignored)
├── .env.example             # Clean template
├── .gitignore
├── .npmrc
├── .prettierrc
├── docker-compose.yml       # Local Postgres + Redis only
├── Dockerfile               # Multi-stage backend + Chromium
├── eslint.config.mjs
├── nest-cli.json
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── README.md
└── tsconfig.json
```

**Assessment:** The folder structure is now clean, simple, and modular. Only `docs/TELEMIND_AWS_DEPLOYMENT_MASTER_PLAN.md` (this plan) and a production `docker-compose.prod.yml` + `nginx/` config (when approved) are needed.

---

## 07. Environment Variable Audit

### Findings Summary
1. **`QueueModule` (`src/modules/queue/queue.module.ts` L13–42)** calls `dotenv.config()` and reads `process.env.REDIS_URL`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_TLS` directly instead of injecting `ConfigService`.
2. **`credential-vault.ts` (`src/modules/integrations/credential-vault.ts` L4)** reads `process.env.DATA_ENCRYPTION_KEY || process.env.JWT_SECRET` directly.
3. **`WhatsappService` (`src/modules/whatsapp/whatsapp.service.ts` L179–180)** reads `process.env.CHROME_BIN` and `process.env.PUPPETEER_EXECUTABLE_PATH` directly.
4. **Prisma** reads `DATABASE_URL` and `DIRECT_URL` from `.env` / environment.
5. **`.env` currently has:** `TELEGRAM_BOT_TOKEN` empty, `NODE_ENV=production`, and `127.0.0.1` for DB/Redis (local setup).
6. **`CORS_ORIGIN`:** Optional in `ConfigService`; currently unset in `.env` (must be set once the Next.js frontend domain exists).

### Environment Variable Matrix

| Variable Name | Purpose | Used In | Req / Opt | Secret? | Local Status | Production Requirement | Action Needed |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Runtime mode | `config.service.ts`, `main.ts` | Required | No | Set (`production`) | Must be `production` | Keep `production` on EC2 |
| `PORT` | HTTP listen port | `config.service.ts`, `Dockerfile` | Required | No | Set (`3060`) | `3060` (bound to `127.0.0.1` via Docker) | Keep `3060` |
| `DATABASE_URL` | Pooled PostgreSQL URL | `prisma/schema.prisma`, `config.service.ts` | Required | **Yes** | Local Docker `127.0.0.1` | External Supabase/Postgres URL + `?sslmode=require` | Update to external DB URL on EC2 |
| `DIRECT_URL` | Direct PostgreSQL URL (migrations) | `prisma/schema.prisma`, `config.service.ts` | Required | **Yes** | Local Docker `127.0.0.1` | Direct Postgres URL (port `5432`) | Update to external direct DB URL |
| `REDIS_HOST` | Redis hostname | `queue.module.ts` | Required | No | `127.0.0.1` | `redis` (Docker service name) | Set to `redis` in Compose |
| `REDIS_PORT` | Redis port | `queue.module.ts` | Required | No | `6379` | `6379` | Keep `6379` |
| `REDIS_PASSWORD` | Redis auth password | `queue.module.ts`, `docker-compose` | Required | **Yes** | Set | Strong random 32+ char password | Generate new for EC2 |
| `REDIS_URL` | Full Redis URI (overrides host/port) | `queue.module.ts`, `config.service.ts` | Optional | **Yes** | Set (`127.0.0.1`) | Omit if using `REDIS_HOST=redis` + `REDIS_PASSWORD`, or set `redis://:PASS@redis:6379/0` | Ensure host matches `redis` in Docker |
| `REDIS_TLS` | Enable TLS for external Redis | `queue.module.ts` | Optional | No | Unset | Omit for private Docker Redis | None |
| `TELEGRAM_BOT_TOKEN` | Default Telegram bot token | `config.service.ts`, `telegram.service.ts` | Required (Phase A) | **Yes** | **Empty** | Valid `@BotFather` token | Add token before starting |
| `GEMINI_API_KEY` | Google Gemini API key | `config.service.ts`, `ai.service.ts` | Optional (if Groq set) | **Yes** | Set | Valid Gemini key | Rotate if ever exposed |
| `GEMINI_MODEL` | Gemini model name | `config.service.ts`, `ai.service.ts` | Optional | No | `gemini-3.5-flash` | `gemini-3.5-flash` | Keep |
| `GROQ_API_KEY` | Groq API key (Chat + Whisper) | `config.service.ts`, `ai.service.ts` | Required (for voice/primary AI) | **Yes** | Set | Valid Groq key | Keep / rotate as needed |
| `GROQ_MODEL` | Groq chat model | `config.service.ts`, `ai.service.ts` | Optional | No | `openai/gpt-oss-120b` | `openai/gpt-oss-120b` | Keep |
| `JWT_SECRET` | JWT signing key (min 32 chars) | `config.service.ts`, `auth.module.ts` | Required | **Yes** | Set | New random 64-hex secret | Generate fresh for EC2 |
| `DATA_ENCRYPTION_KEY` | AES-256-GCM key for DB credentials | `config.service.ts`, `credential-vault.ts` | Required | **Yes** | Set | New random 64-hex secret (never change after storing tokens!) | Generate fresh & back up |
| `CORS_ORIGIN` | Allowed frontend origins | `config.service.ts`, `main.ts` | Optional (Phase A) / Req (Phase B) | No | Unset | Unset in Phase A; `https://app.yourdomain.com` in Phase B | Set after frontend domain ready |
| `QUEUE_DASHBOARD_USERNAME` | Bull-Board Basic Auth user | `config.service.ts`, `main.ts` | Optional | No | Unset | Set if exposing `/admin/queues`, else keep disabled | Set or keep `/admin/queues` local-only |
| `QUEUE_DASHBOARD_PASSWORD` | Bull-Board Basic Auth pass | `config.service.ts`, `main.ts` | Optional | **Yes** | Unset | Strong random password if enabled | Set or keep `/admin/queues` local-only |
| `CHROME_BIN` / `PUPPETEER_EXECUTABLE_PATH` | Chromium binary path | `whatsapp.service.ts`, `Dockerfile` | Optional (auto-set in Docker) | No | Unset (auto-detects Edge) | `/usr/bin/chromium` (set in `Dockerfile`) | Already set in `Dockerfile` |

---

## 08. Proposed Production Environment Template

### Proposed `.env.example` (Local Development)

```env
NODE_ENV=development
PORT=3060

# Local Docker PostgreSQL + pgvector
DATABASE_URL=postgresql://telemind_admin:replace_with_local_db_password@127.0.0.1:5432/telemind?schema=public
DIRECT_URL=postgresql://telemind_admin:replace_with_local_db_password@127.0.0.1:5432/telemind?schema=public

# Local Docker Redis
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=replace_with_local_redis_password

# Telegram Bot (@BotFather)
TELEGRAM_BOT_TOKEN=

# AI Providers
GROQ_API_KEY=replace_with_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
GEMINI_API_KEY=replace_with_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash

# Security
JWT_SECRET=replace_with_64_char_random_hex
DATA_ENCRYPTION_KEY=replace_with_different_64_char_random_hex
```

### Proposed `.env.production.example` (EC2 Server — NEVER commit actual `.env.production`)

```env
NODE_ENV=production
PORT=3060

# External PostgreSQL (e.g., Supabase Pooler + Direct URL, or external pgvector)
DATABASE_URL=postgresql://postgres.PROJECT_REF:URL_ENCODED_PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5&pool_timeout=10&schema=public
DIRECT_URL=postgresql://postgres:URL_ENCODED_PASSWORD@db.PROJECT_REF.supabase.co:5432/postgres?schema=public

# Private Docker Compose Redis (service name "redis", never expose port 6379 publicly)
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=replace_with_generated_strong_redis_password

# Telegram Bot (@BotFather) — stop local polling before starting EC2!
TELEGRAM_BOT_TOKEN=replace_with_telegram_bot_token

# AI Providers
GROQ_API_KEY=replace_with_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
GEMINI_API_KEY=replace_with_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash

# Security (generate with: openssl rand -hex 32)
JWT_SECRET=replace_with_generated_64_hex_secret
DATA_ENCRYPTION_KEY=replace_with_different_generated_64_hex_secret

# Bull-Board Dashboard (keep disabled or set strong credentials)
QUEUE_DASHBOARD_USERNAME=replace_with_admin_username
QUEUE_DASHBOARD_PASSWORD=replace_with_generated_strong_password

# Phase B Only: Set after frontend domain is live
# CORS_ORIGIN=https://yourdomain.com
```

### Lifecycle of Values
- **Unchanged:** `NODE_ENV=production`, `PORT=3060`, `REDIS_HOST=redis`, `REDIS_PORT=6379`, `GROQ_MODEL`, `GEMINI_MODEL`.
- **Change before deployment:** `DATABASE_URL`, `DIRECT_URL`, `TELEGRAM_BOT_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY`.
- **Generate securely on EC2 (`openssl rand -hex 32`):** `REDIS_PASSWORD`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `QUEUE_DASHBOARD_PASSWORD`.
- **Change after domain configuration:** Let's Encrypt cert paths in Nginx, `server_name` in Nginx.
- **Change after frontend deployment (Phase B):** `CORS_ORIGIN=https://yourdomain.com`.

---

## 09. Application Security Audit

| Area | Current State | Risk | Recommendation | Phase |
| :--- | :--- | :--- | :--- | :--- |
| **HTTP Headers** | `helmet()` enabled (`src/main.ts` L19) | Low | Keep `helmet()`; add `app.set('trust proxy', 1)` behind Nginx. | P1 |
| **Auth & Passwords** | `scrypt` + random 16-byte salt + `timingSafeEqual` | Low | Solid implementation; add rate limiting on `/api/v1/auth/login` & `/register`. | P1 |
| **Input Validation** | `ValidationPipe({ whitelist: true, transform: true })` | Low | Good; DTOs validate inputs. | Done |
| **SQL Injection** | Prisma parameterized `$queryRaw` / `$executeRaw` | Low | Safe; no string-concatenated SQL found. | Done |
| **Swagger / Debug** | No Swagger UI exposed | Low | Keep disabled in production. | Done |
| **Queue Dashboard** | `/admin/queues` open if `NODE_ENV !== 'production'` | Medium | Block `/admin/queues` in Nginx publicly (access via SSH tunnel only). | P1 |
| **WhatsApp QR Page** | `GET /api/v1/whatsapp/qr` requires JWT + `no-store` headers | Low | Good; Phase A uses terminal QR over SSH. | Done |
| **Rate Limiting** | None in Nginx or NestJS | High | Add Nginx `limit_req` + `@nestjs/throttler` before public access. | P1 |
| **File Uploads** | `10 MB` limit, extension allowlist (`pdf,txt,md,csv,json`) | Medium | Match Nginx `client_max_body_size 12m;` and validate MIME/magic bytes later. | P1 |
| **EC2 Metadata** | Default IMDS | Medium | Require **IMDSv2** (`HttpTokens: required`) on EC2 launch. | P1 |

---

## 10. Docker Readiness Report

- **`Dockerfile` Review:**
  - Multi-stage build (`dependencies` → `build` → `runtime`) on `node:22-bookworm-slim` is clean.
  - Installs `chromium`, `ca-certificates`, `fonts-liberation`, `openssl` and sets `PUPPETEER_SKIP_DOWNLOAD=true` + `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium` (good: saves ~300 MB image size).
  - Runs as non-root `telemind:1001` and creates `/app/.wwebjs_auth`.
  - **Gap:** `CMD ["node", "dist/main.js"]` does not run `prisma migrate deploy`, and `docker-compose.yml` only contains `postgres` and `redis` (no `backend` service).
- **Build Strategy Comparison (Low-Memory EC2):**
  - **Option A (Build on EC2):** High RAM spike (`pnpm install` + `nest build` uses 1–1.5 GB RAM); needs 2 GB swap on `t3.small`. Simple for Phase A.
  - **Option B (Build locally & `docker save` / `scp`):** Slow upload on residential broadband; manual. Not recommended.
  - **Option C (GitHub Actions → GHCR → `docker compose pull` on EC2):** Zero build CPU/RAM spike on EC2, fast rollbacks via image tags. **Recommended for Phase B/C**; Option A with 2 GB swap is acceptable for Phase A initial setup.

---

## 11. Proposed Docker Configuration

> **Note:** Do not apply until approved.

### Proposed `docker-compose.prod.yml` (Backend + Private Redis, External Postgres)

```yaml
services:
  redis:
    image: redis:7-alpine
    container_name: telemind-redis
    restart: unless-stopped
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD:?Set REDIS_PASSWORD in .env.production}
    command:
      - sh
      - -c
      - exec redis-server --requirepass "$$REDIS_PASSWORD" --appendonly yes --maxmemory 192mb --maxmemory-policy noeviction
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD-SHELL", "REDISCLI_AUTH=$$REDIS_PASSWORD redis-cli ping | grep -q PONG"]
      interval: 20s
      timeout: 5s
      retries: 5
      start_period: 10s
    mem_limit: 224m
    cpus: 0.25
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"
    networks:
      - internal

  backend:
    build:
      context: .
      dockerfile: Dockerfile
    image: telemind-backend:latest
    container_name: telemind-backend
    restart: unless-stopped
    env_file:
      - .env.production
    environment:
      NODE_ENV: production
      PORT: 3060
      REDIS_HOST: redis
      REDIS_PORT: 6379
      CHROME_BIN: /usr/bin/chromium
      PUPPETEER_EXECUTABLE_PATH: /usr/bin/chromium
      NODE_OPTIONS: --max-old-space-size=640
    ports:
      # Bind ONLY to loopback so Nginx on Ubuntu proxies to it; never expose 3060 publicly!
      - "127.0.0.1:3060:3060"
    volumes:
      - whatsapp_auth:/app/.wwebjs_auth
    depends_on:
      redis:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3060/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 8s
      retries: 3
      start_period: 60s
    mem_limit: 1200m
    cpus: 1.5
    logging:
      driver: "json-file"
      options:
        max-size: "15m"
        max-file: "5"
    networks:
      - internal

networks:
  internal:
    driver: bridge

volumes:
  redis_data:
  whatsapp_auth:
```

---

## 12. Nginx Readiness Report

### Option A (Host-Installed Ubuntu Nginx) vs Option B (Containerized Nginx)

| Criteria | Option A: Host-Installed Nginx (Ubuntu) | Option B: Dockerized Nginx |
| :--- | :--- | :--- |
| **Certbot / Let's Encrypt** | Native `python3-certbot-nginx` + systemd auto-renewal | Requires shared certbot volumes + manual reload hooks |
| **RAM Overhead** | ~15–25 MB directly on host | ~30–50 MB + extra container management |
| **Frontend Independence** | Can route to backend Docker (`127.0.0.1:3060`), future frontend Docker (`127.0.0.1:3000`), or static files without touching backend Compose | Requires shared Docker network across backend & frontend Compose stacks |
| **Security** | Backend bound strictly to `127.0.0.1:3060` | Backend exposed on bridge network |

**Recommendation:** **Option A — Host-Installed Ubuntu Nginx** proxying to `127.0.0.1:3060`.

### Routing Verification Against NestJS
- NestJS (`src/main.ts` L51–53) sets `app.setGlobalPrefix('api/v1', { exclude: ['admin/queues', 'admin/queues/(.*)', 'health'] })`.
- Therefore:
  - `/health` → `proxy_pass http://telemind_backend/health;`
  - `/api/v1/` → `proxy_pass http://telemind_backend;` (**no trailing slash** so `/api/v1/...` is preserved without stripping or duplicating!).

---

## 13. Proposed Nginx Configuration

### 1. Backend-Only (Initial Private Testing Without Domain)
Restrict to your trusted IP or SSH tunnel; do **not** leave plain HTTP open to `0.0.0.0/0` for production auth traffic.

```nginx
upstream telemind_backend {
    server 127.0.0.1:3060;
    keepalive 32;
}

server {
    listen 80 default_server;
    server_name _;

    client_max_body_size 12m;

    location = /health {
        proxy_pass http://telemind_backend/health;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }

    location /api/v1/ {
        # Restrict during pre-SSL IP testing (replace with your IP or use SSH tunnel)
        allow 127.0.0.1;
        # allow YOUR_HOME_PUBLIC_IP/32;
        deny all;

        proxy_pass http://telemind_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    location /admin/queues {
        allow 127.0.0.1;
        deny all;
        proxy_pass http://telemind_backend;
    }
}
```

### 2. Backend With Domain & HTTPS (Certbot-Managed) + Future Same-Server Frontend

```nginx
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=10r/s;
limit_req_zone $binary_remote_addr zone=auth_limit:10m rate=5r/m;

map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

upstream telemind_backend {
    server 127.0.0.1:3060;
    keepalive 32;
}

# Future Phase B frontend upstream (uncomment when Next.js is deployed on same EC2)
# upstream telemind_frontend {
#     server 127.0.0.1:3000;
#     keepalive 16;
# }

server {
    listen 80;
    server_name api.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name api.yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/api.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.yourdomain.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

    client_max_body_size 12m;

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    gzip on;
    gzip_types text/plain application/json application/javascript text/css;

    location = /health {
        proxy_pass http://telemind_backend/health;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        access_log off;
    }

    location /api/v1/auth/ {
        limit_req zone=auth_limit burst=10 nodelay;
        proxy_pass http://telemind_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/v1/ {
        limit_req zone=api_limit burst=20 nodelay;
        proxy_pass http://telemind_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        # AI streaming / SSE support
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 180s;
        proxy_send_timeout 180s;
    }

    location /admin/queues {
        allow 127.0.0.1;
        deny all;
        proxy_pass http://telemind_backend;
    }

    # Future Phase B (Same-Domain Approach):
    # location / {
    #     proxy_pass http://telemind_frontend;
    #     proxy_http_version 1.1;
    #     proxy_set_header Host $host;
    #     proxy_set_header Upgrade $http_upgrade;
    #     proxy_set_header Connection $connection_upgrade;
    # }
}
```

### Nginx Operations & Troubleshooting Commands
```bash
sudo apt update && sudo apt install -y nginx       # Install Nginx
sudo nginx -t                                      # Validate syntax before reload
sudo systemctl reload nginx                        # Zero-downtime reload
sudo systemctl status nginx                        # Check service status
sudo tail -f /var/log/nginx/error.log              # Debug 502/504/413 errors
sudo tail -f /var/log/nginx/access.log             # Inspect incoming requests
```
- **502 Bad Gateway:** Backend container crashed or not listening on `127.0.0.1:3060` (`docker compose -f docker-compose.prod.yml ps`).
- **504 Gateway Timeout:** AI/PDF request exceeded `proxy_read_timeout` (raise to `180s`).
- **413 Request Entity Too Large:** Increase `client_max_body_size 12m;`.
- **AI Streaming / SSE stalls:** Ensure `proxy_buffering off;` and `proxy_cache off;` are set.
- **Rollback:** Keep backup copy `/etc/nginx/sites-available/telemind.bak` and restore + `sudo nginx -t && sudo systemctl reload nginx`.

---

## 14. Database Readiness Report

- **Schema (`prisma/schema.prisma`):** Uses PostgreSQL extensions `vector` (`pgvector`), `uuid-ossp`, and `pg_trgm`. Vector dimensions are `768` (`vector(768)`).
- **Supabase vs External PostgreSQL:**
  - If using **Supabase**: `DATABASE_URL` must use the **Session/Transaction Pooler** (`?pgbouncer=true&connection_limit=5&pool_timeout=10&schema=public` on port `6543`) and `DIRECT_URL` must use the **Direct Connection** (port `5432`) for `prisma migrate deploy`. Note: Supabase Free Plan pauses after 7 days of inactivity and direct connections may require IPv6 or Session Pooler on IPv4-only EC2!
  - If using **local/self-hosted `pgvector/pgvector:pg16`**: Works over IPv4 without IPv6 issues.
- **Migration Risk (`P0-02`):** 3 migrations exist in `prisma/migrations/`, while local development used `prisma db push --accept-data-loss`. Before production deployment, verify `prisma migrate status` against a staging/fresh DB and generate any missing migration so `npx prisma migrate deploy` runs cleanly.

---

## 15. Redis Readiness Report

- **Usage:** BullMQ `document-processing` queue (`QueueModule`) and Bull-Board (`/admin/queues`).
- **Config:** `redis:7-alpine` with `--requirepass`, `--appendonly yes` (AOF persistence), `--maxmemory 192mb`, and `--maxmemory-policy noeviction` (mandatory for BullMQ so queue keys are never evicted!).
- **Isolation:** Bound strictly to the private Docker `internal` network with **zero** host port publishing (`ports:` omitted in `docker-compose.prod.yml`).

---

## 16. Telegram Readiness Report

- **Implementation (`src/modules/telegram/telegram.service.ts`):** Uses `Telegraf` v4.16.3 **long polling** (`bot.launch({ dropPendingUpdates: true })`).
- **Token Loading:** Reads `TELEGRAM_BOT_TOKEN` from `ConfigService` (`.env`) on startup and connects to the default organization, plus restores any DB-stored workspace bots.
- **Network / Domain / Nginx:** Long polling makes **outbound** HTTPS requests to `api.telegram.org` — **no public domain, no inbound port, and no Nginx route** are required for Phase A!
- **Critical Operational Rule:** Telegram rejects duplicate polling (`409 Conflict`) if both your local PC and EC2 poll the same `TELEGRAM_BOT_TOKEN` simultaneously. **Always stop local `pnpm dev` before starting EC2.**
- **Future Multi-User Comparison (Phase C):**
  - *Individual user-provided bot tokens:* Full brand/bot isolation per user, but each user must create a bot in `@BotFather` and paste a token; server holds N polling/webhook handlers. (Already partially built in `IntegrationsService` + `credential-vault.ts`!)
  - *Shared bot with account linking (`/start <link_code>`):* Zero `@BotFather` friction for users, single webhook endpoint, lower RAM — but all users share one bot identity.
  - **Recommendation:** Keep individual tokens for power users/workspaces (already implemented) and optionally add shared-bot deep-link onboarding later in Phase C.

---

## 17. WhatsApp Readiness Report

- **Implementation (`src/modules/whatsapp/whatsapp.service.ts`):** Uses `whatsapp-web.js` v1.34.8 with `LocalAuth({ dataPath: './.wwebjs_auth' })`, Puppeteer + system Chromium (`/usr/bin/chromium` in Docker), `qrcode-terminal` for SSH terminal QR, and `@lid` fallback (`this.client.sendMessage`).
- **Persistence:** Session survives container restarts, image rebuilds, and EC2 reboots **only if** `/app/.wwebjs_auth` is mounted to a persistent Docker volume (`whatsapp_auth:/app/.wwebjs_auth`).
- **Security Note:** Never log raw QR strings to persistent log files if avoidable; view QR interactively via `docker logs -f telemind-backend` over SSH and clear terminal after scanning.
- **RAM & Scaling Reality:**
  - 1 Chromium + WhatsApp Web session consumes **~350–600 MB RAM** (peaks ~750 MB).
  - Running multiple `whatsapp-web.js` Chromium instances for Phase C multi-user SaaS does **not** scale linearly on a small EC2 (10 users ≈ 4–6 GB RAM) and carries unofficial automation account-ban risks.
  - **Recommendation:** Use `whatsapp-web.js` for Phase A/B single-account/demo use; migrate to the **official WhatsApp Cloud API** (Meta webhooks) when onboarding multiple paying users in Phase C.

---

## 18. GitHub First-Push Checklist

Verified via `git status -s` & `git remote -v`:
- Remote `origin` is already set to `https://github.com/SoumadeepGhosh/TeleMind.git` on branch `main`.
- Working tree currently has uncommitted modifications (`.env.example`, `.gitignore`, `package.json`, `src/...`) and uncommitted deletions (`.wwebjs_auth_active/`, `.wwebjs_auth_test_v/`, `docs/`, `frontend/`).

**Checklist before pushing (DO NOT run until ready):**
1. `[ ]` Verify `.env`, `.env.*` (except `.env.example`), `.wwebjs_auth*`, `dist/`, `node_modules/`, `*.pem`, `*.key` are ignored (`git check-ignore -v .env`).
2. `[ ]` Confirm no secrets exist in staged files (`git diff --cached`).
3. `[ ]` Stage cleaned deletions and source updates, commit cleanly, and push to a **Private** GitHub repository.
4. `[ ]` On EC2, configure a **read-only GitHub Deploy Key** (`ssh-keygen -t ed25519`) rather than personal passwords/PATs.

---

## 19. AWS Infrastructure Recommendation

| Component | Recommendation | Rationale |
| :--- | :--- | :--- |
| **Region** | **Mumbai (`ap-south-1`)** (or `ap-southeast-2` if DB is there) | Lowest latency for India/APAC users, Telegram/WhatsApp/Groq/Gemini edge routing, and matches `ap-south-1` Supabase/users. |
| **OS** | **Ubuntu Server 24.04 LTS (64-bit x86_64)** | Long-term support, native `nginx` + `certbot` + Docker Engine support, full `chromium` compatibility. |
| **Instance Type** | **`t3.small` (2 vCPU, 2 GiB RAM)** (+ 2 GB swap) | `t3.micro` (1 GiB RAM) is too tight for NestJS + Chromium + Redis + Nginx and risks OOM crashes. |
| **Storage** | **30 GB EBS `gp3`** | Fits within 30 GB Free Tier EBS allowance; 3,000 IOPS baseline; leaves room for Docker images, Chromium, swap, and logs. |
| **Database** | **External Supabase / PostgreSQL (`pgvector`)** | Keeps heavy Postgres I/O & RAM off the 2 GB EC2 instance. |

---

## 20. AWS Free Tier Eligibility

Based on current official AWS Free Tier documentation (updated July 2025):
- **Free Plan vs Paid Plan:** New AWS accounts choose between a **Free Account Plan** (up to 6 months or credit exhaustion, blocks high-cost services, auto-closes without billing) and a **Paid Account Plan** (credits valid 12 months, shifts to Pay-As-You-Go after credits expire).
- **12-Month Compute/Storage Free Tier (older/eligible accounts):** Up to **750 hrs/month** of `t3.micro` (where eligible) + **30 GB EBS** + **750 hrs/month** of 1 Public IPv4 address for the first 12 months.
- **`t3.small`:** Not included in the 750-hr `t3.micro` Free Tier compute allowance — billed against your **AWS promotional credits** (~$156) first, then On-Demand.
- **Always-Check Rule:** Always verify your exact plan, credit balance, and expiration date in the **AWS Billing & Cost Management Console** before launching.

---

## 21. AWS Cost Estimation

Using verified `ap-south-1` (Mumbai) On-Demand estimates (without Free Tier, covered by ~$156 credits while valid):

| Resource | `t3.micro` (Min Viable / Risky) | `t3.small` (Recommended Pilot) | `t3.medium` (Future Scale) |
| :--- | :--- | :--- | :--- |
| **EC2 Compute (730 hrs/mo)** | ~$0.0104/hr (~$7.59/mo) | ~$0.0208/hr (~$15.18/mo) | ~$0.0416/hr (~$30.37/mo) |
| **EBS `gp3` (30 GB)** | ~$2.40–$2.74/mo | ~$2.40–$2.74/mo | ~$2.40–$2.74/mo |
| **Public IPv4 ($0.005/hr)** | ~$3.65/mo | ~$3.65/mo | ~$3.65/mo |
| **Data Transfer (Out)** | ~$0–$1/mo (low chat traffic) | ~$0–$1/mo | ~$1–$3/mo |
| **Total Monthly (No Free Tier)** | **~$13.65–$15/mo** (~$0.46/day) | **~$21.25–$22.50/mo** (~$0.71/day) | **~$36.50–$40/mo** |
| **With ~$156 AWS Credits** | ~10–11 months (until credit expiry) | **~6.9–7.3 months** (until credit expiry) | ~3.9–4.2 months |

**External Expenses (Separate from AWS):**
- **Groq / Gemini APIs:** Free tiers available; paid usage depends on message volume.
- **Supabase:** Free tier ($0/mo, pauses after 7 days inactivity) or Pro ($25/mo).
- **Domain Name:** ~$10–$15/year (e.g., Cloudflare/Namecheap); SSL via Let's Encrypt is **$0**.

---

## 22. EC2 Resource Estimation

*(Estimates based on Node 22 + Chromium + Redis 7 + Ubuntu 24.04; measure with `docker stats` & `free -h` after deploy.)*

| Service / Component | Min RAM | Expected RAM | Peak RAM | CPU | Disk | Potential Risks |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Ubuntu 24.04 OS + systemd** | 180 MB | 250 MB | 350 MB | Low | ~2.5 GB | Unattended upgrades |
| **Host Nginx** | 15 MB | 25 MB | 50 MB | Very Low | ~50 MB | Log growth if unrotated |
| **Docker Engine + Overlay2** | 80 MB | 120 MB | 200 MB | Low | ~4–6 GB (images) | Build cache bloat |
| **Redis 7 (`maxmemory 192m`)** | 20 MB | 45 MB | 210 MB | Low | ~100 MB | OOM if `maxmemory` unset |
| **NestJS Backend (Node 22)** | 150 MB | 260 MB | 550 MB | Medium (PDF/AI) | ~500 MB | `chatHistories` Map growth |
| **Chromium / Puppeteer (WhatsApp)** | 280 MB | 450 MB | 750 MB | Medium | ~300 MB (session) | Crash / zombie process |
| **Total Steady-State** | **~725 MB** | **~1.15 GB** | **~2.11 GB** | **2 vCPU** | **~10–12 GB** | **OOM on 1 GB `t3.micro`** |

**Conclusion:** `t3.small` (2 GB RAM) + **2 GB `/swapfile`** (`vm.swappiness=10`) + **30 GB `gp3`** is the minimum reliable production configuration.

---

## 23. AWS Security Group Configuration

| Port | Protocol | Source | Purpose | Phase A (Initial) | Phase B (Future) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **22** | TCP | **Your IP /32 only** | SSH administration & terminal QR | **Yes** | **Yes** |
| **80** | TCP | `0.0.0.0/0` (or Your IP pre-domain) | HTTP → HTTPS redirect & Certbot ACME | **Yes** (Your IP until domain) | **Yes** |
| **443** | TCP | `0.0.0.0/0` | HTTPS API & Future Frontend | **Yes** (once domain/SSL ready) | **Yes** |
| **3060** | TCP | **DO NOT OPEN** | NestJS backend (bound to `127.0.0.1`) | **No** | **No** |
| **3000** | TCP | **DO NOT OPEN** | Future Next.js (proxied by Nginx) | **No** | **No** |
| **6379** | TCP | **DO NOT OPEN** | Redis (private Docker network) | **No** | **No** |
| **5432** | TCP | **DO NOT OPEN** | PostgreSQL (external DB outbound only) | **No** | **No** |

---

## 24. Backend-Only Deployment Architecture

- **Ubuntu Host** runs `nginx` (ports 80/443) and `docker`.
- **Nginx** proxies `/health` and `/api/v1/*` to `127.0.0.1:3060` (and blocks `/admin/queues` externally).
- **Docker Compose (`internal` bridge network)** runs:
  - `telemind-backend` (`127.0.0.1:3060:3060`, volume `whatsapp_auth:/app/.wwebjs_auth`)
  - `telemind-redis` (no host ports, volume `redis_data:/data`)
- **Outbound connections** from `telemind-backend`: External PostgreSQL (`5432`/`6543`), Telegram (`api.telegram.org`), WhatsApp Web, Groq, Gemini.

---

## 25. Complete Step-by-Step Deployment Guide (Phases 01–68)

> **Command Environment Labels:** `[LOCAL - WINDOWS POWERSHELL]`, `[LOCAL - GIT BASH]`, `[AWS CONSOLE]`, `[EC2 - UBUNTU SSH]`, `[DOCKER CONTAINER]`, `[GITHUB ACTIONS]`

### STAGE 1 — LOCAL PROJECT PREPARATION (Phases 01–09)
- **Phase 01–02 (Audit & Dependencies):** Completed in this document.
  - `[LOCAL - WINDOWS POWERSHELL]` `pnpm.cmd exec nest build; pnpm.cmd lint` — Verify 0 compile/lint errors.
- **Phase 03 (Mandatory Backend Fixes):** Implement `P0-01`..`P0-05` after your approval (create `docker-compose.prod.yml`, reconcile Prisma migrations, add `trust proxy` + `chatHistories` cap). Time: ~2–3 hrs.
- **Phase 04 (Environment Prep):** Add `TELEGRAM_BOT_TOKEN` in `.env` and prepare `.env.production.example` (no secrets). Time: 15 min.
- **Phase 05 (DB & Redis Verification):** `[LOCAL - WINDOWS POWERSHELL]` `pnpm.cmd exec prisma migrate status` — Verify migration state. Time: 15 min.
- **Phase 06–07 (Docker & Nginx Prep):** Add `docker-compose.prod.yml` and Nginx template to repo. Time: 45 min.
- **Phase 08–09 (Local Prod Simulation & E2E):** `[LOCAL - WINDOWS POWERSHELL]` `docker compose -f docker-compose.prod.yml build` and test `/health`. Time: 30 min.

### STAGE 2 — GITHUB PREPARATION (Phases 10–13)
- **Phase 10–11 (Secret Protection & Git Prep):**
  - `[LOCAL - WINDOWS POWERSHELL]` `git status -s` and `git check-ignore -v .env` — Ensure `.env` and `.wwebjs_auth*` are ignored.
- **Phase 12–13 (Private Repo & First Push):**
  - `[LOCAL - WINDOWS POWERSHELL]` `git add -A; git commit -m "chore: clean backend-only deployment setup"; git push origin main` — Pushes clean backend to private GitHub repo. Time: 15 min.

### STAGE 3 — AWS INFRASTRUCTURE (Phases 14–23)
- **Phase 14–15 (Billing & Budgets):**
  - `[AWS CONSOLE]` Billing & Cost Management → **Credits** (verify balance & expiry) → **Free Tier** → **Budgets** → Create Zero-Spend / Monthly Cost Budget (e.g., $25 alert). *Note: Billing alerts notify only; they do not stop EC2.* Time: 15 min. Charges: $0.
- **Phase 16–19 (Region, EC2, EBS, Security Group):**
  - `[AWS CONSOLE]` Region `ap-south-1` → EC2 → Launch Instance: `telemind-prod`, **Ubuntu 24.04 LTS**, **`t3.small`**, **30 GB `gp3`**, **IMDSv2 Required**, Key Pair (`.pem`), Security Group (22 from Your IP, 80/443 from 0.0.0.0/0 or Your IP initially). Allocate 1 Elastic IP if using a domain. Time: 20 min. Charges: ~$0.71/day (covered by credits).
- **Phase 20–23 (SSH, Ubuntu Hardening, Swap, Docker):**
  - `[LOCAL - WINDOWS POWERSHELL]` `ssh -i C:\path\to\telemind-key.pem ubuntu@<EC2_PUBLIC_IP>`
  - `[EC2 - UBUNTU SSH]`
    ```bash
    sudo apt update && sudo apt upgrade -y
    sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
    echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.conf && sudo sysctl -p
    sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw --force enable
    curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker ubuntu
    ```
    Log out and back in for `docker` group to apply. Time: 30 min.

### STAGE 4 — BACKEND DEPLOYMENT (Phases 24–37)
- **Phase 24–25 (Deploy Key & Clone):**
  - `[EC2 - UBUNTU SSH]` `ssh-keygen -t ed25519 -C "telemind-ec2"` → Add `~/.ssh/id_ed25519.pub` to GitHub Repo → Settings → Deploy Keys (Read-only) → `git clone git@github.com:SoumadeepGhosh/TeleMind.git ~/telemind`.
- **Phase 26–27 (`.env.production` & Permissions):**
  - `[EC2 - UBUNTU SSH]` `cd ~/telemind && cp .env.production.example .env.production && chmod 600 .env.production && nano .env.production` (fill DB URLs, `openssl rand -hex 32` secrets, AI keys, and `TELEGRAM_BOT_TOKEN`).
- **Phase 28–32 (Migrate, Start Redis & Backend, Verify Health):**
  - **Important:** Stop local `pnpm dev` first so Telegram doesn't conflict!
  - `[EC2 - UBUNTU SSH]`
    ```bash
    docker compose -f docker-compose.prod.yml --env-file .env.production up -d redis
    docker compose -f docker-compose.prod.yml --env-file .env.production run --rm backend npx prisma migrate deploy
    docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend
    curl -s http://127.0.0.1:3060/health
    ```
  - Expected output: `{"status":"ok"}`.
- **Phase 33–34 (Nginx Reverse Proxy):**
  - `[EC2 - UBUNTU SSH]` Install Nginx, create `/etc/nginx/sites-available/telemind`, symlink to `sites-enabled/`, `sudo nginx -t && sudo systemctl reload nginx`.
- **Phase 35–37 (Telegram, WhatsApp QR, AI Test):**
  - `[EC2 - UBUNTU SSH]` `docker logs -f telemind-backend` → Verify `@YourBot connected` and scan the terminal WhatsApp QR code → `Ctrl+C` and clear terminal. Send a test message to both bots.

### STAGE 5 — RELIABILITY AND SECURITY (Phases 38–48)
- **Phase 38–40 (Restart, Reboot, Session Persistence):**
  - `[EC2 - UBUNTU SSH]` `docker compose -f docker-compose.prod.yml restart backend` and `sudo reboot` → verify `docker ps` shows `healthy` and WhatsApp reconnects without QR.
- **Phase 41–44 (Monitoring, Logrotate, Backups, Security):** Verify `free -h`, `docker stats`, `df -h`, `ss -tulpn` (ensure 3060/6379 are `127.0.0.1`/internal only).
- **Phase 45–48 (Domain, HTTPS, Rate Limiting):** Point DNS `A` record to Elastic IP, run `sudo certbot --nginx -d api.yourdomain.com`, enable Nginx `limit_req_zone`, verify `https://api.yourdomain.com/health`.

### STAGE 6 — AUTOMATION (Phases 49–53)
- **Phase 49–50 (Manual Update & Rollback):** `git pull` → `docker compose ... build` → `migrate deploy` → `up -d`; rollback via previous Git tag/image tag.
- **Phase 51–53 (GitHub Actions CI/CD):** Automated lint, test, build, push to GHCR, SSH deploy to EC2.

### STAGE 7 — FUTURE FRONTEND (Phases 54–68)
- **Phase 54–61 (Next.js App & Backend APIs):** Add refresh tokens, `/conversations`, SSE streaming, multi-user WhatsApp/Cloud API, CORS (`CORS_ORIGIN`), deploy Next.js.
- **Phase 62–68 (Full-Stack Routing, SSL, Scaling):** Configure Nginx routes, verify WebSockets/SSE, run end-to-end tests, scale vertically (`t3.medium`) or separate frontend to Vercel.

---

## 26. Domain and HTTPS Configuration

- **Initial Pre-Domain Testing:** Use `ssh -i key.pem -L 3060:127.0.0.1:3060 ubuntu@<EC2_IP>` to test `http://127.0.0.1:3060/health` privately without exposing HTTP publicly.
- **Static IP:** EC2 public IPs change on stop/start unless you attach an **Elastic IP** (1 Elastic IP attached to a running instance incurs the standard `$0.005/hr` Public IPv4 fee—no extra charge beyond the single IP).
- **DNS:** Create an `A` record (`api.yourdomain.com` → `<ELASTIC_IP>`).
- **SSL (Let's Encrypt / Certbot):** Certificates are valid for **90 days** (rate limits: 50 certs/week/domain, 5 duplicate certs/week). Always test with `sudo certbot renew --dry-run`.

---

## 27. Rate Limiting Strategy

| Layer | Target | Recommended Limit | Notes |
| :--- | :--- | :--- | :--- |
| **Nginx** | `/api/v1/auth/` | `5r/m`, `burst=10` | Blocks brute-force login/register |
| **Nginx** | `/api/v1/` | `10r/s`, `burst=20` | Protects general API without breaking polling/SSE |
| **NestJS (`@nestjs/throttler`)** | `/knowledge/ask`, AI chat | Per-user JWT quota (Phase B) | Prevents single authenticated user from draining Groq/Gemini credits |
| **Exclusions** | Telegram/WhatsApp bots | Not limited by Nginx IP rules | Bots run outbound/internal; apply per-chat cooldowns in service if needed |

---

## 28. Testing and Verification Plan

| Test ID | Category | Objective | Procedure | Expected Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **T-01** | App | Build & Lint | `pnpm.cmd exec nest build && pnpm.cmd lint` | Exit 0, 0 errors | Verified locally |
| **T-02** | App | Unit Tests | `pnpm.cmd test` | Automated suite passes | Missing (`0` tests) |
| **T-03** | Docker | Prod Build & Boot | `docker compose -f docker-compose.prod.yml up -d --build` | `redis` & `backend` `healthy` | Pending (`P0-01`) |
| **T-04** | DB | Migration Deploy | `npx prisma migrate deploy` | All migrations applied cleanly | Pending (`P0-02`) |
| **T-05** | Nginx | Reverse Proxy & TLS | `curl -I https://api.yourdomain.com/health` | `200 OK`, TLS valid | Pending |
| **T-06** | Security | Port Exposure | `ss -tulpn` on EC2 + external port scan | Only 22, 80, 443 open externally | Pending |
| **T-07** | Integrations | Telegram & WhatsApp | Send `"Hello"` after deploy; restart container | Both reply; WhatsApp reconnects with no QR | Manual check |
| **T-08** | Reliability | EC2 Reboot | `sudo reboot` → wait 90s → `curl /health` | `200 OK`, all containers auto-start | Pending |

---

## 29. Troubleshooting Guide

- **502 Bad Gateway:** `docker ps` → check if `telemind-backend` is restarting (`docker logs --tail 100 telemind-backend`).
- **504 Gateway Timeout:** Raise `proxy_read_timeout 180s;` in Nginx.
- **Prisma `P1000` / `ENOTFOUND`:** Check `DATABASE_URL` / `DIRECT_URL`, URL-encode special chars in password (`@` → `%40`), and verify Supabase IPv4 pooler vs direct IPv6.
- **Telegram `409 Conflict`:** Another instance (local PC) is polling the same token — stop local server.
- **WhatsApp Chromium crash / OOM:** Check `dmesg -T | grep -i oom` and `free -h`; verify 2 GB swap is active.

---

## 30. Monitoring and Logging

Use built-in Linux + Docker tools ($0 extra AWS cost; avoid paid CloudWatch custom metrics/logs initially):
```bash
docker ps                                          # Container status & health
docker stats --no-stream                           # Live CPU & RAM per container
docker logs -f --tail 100 telemind-backend         # Application logs
free -h && swapon --show                           # RAM & Swap usage
df -h                                              # Disk usage
sudo ss -tulpn                                     # Verify only 22, 80, 443 public
sudo certbot certificates                          # Check SSL expiry
```
Use a free external uptime monitor (e.g., UptimeRobot / Better Stack) pinging `https://api.yourdomain.com/health` every 5 minutes.

---

## 31. Backup and Disaster Recovery

- **PostgreSQL:** Rely on Supabase automated backups (or scheduled `pg_dump` compressed + encrypted to private S3/off-server storage).
- **`.env.production` & `DATA_ENCRYPTION_KEY`:** Store an encrypted copy in a password manager (losing `DATA_ENCRYPTION_KEY` invalidates stored encrypted credentials).
- **WhatsApp Volume (`whatsapp_auth`):** Back up periodically with a temporary Alpine container tar (`docker run --rm -v telemind_whatsapp_auth:/data -v ~/backups:/backup alpine tar czf /backup/wwebjs_auth_$(date +%F).tar.gz -C /data .`).
- **Nginx & Certs:** Back up `/etc/nginx/sites-available/telemind` and `/etc/letsencrypt/`.

---

## 32. Application Update Procedure

1. `[EC2 - UBUNTU SSH]` `cd ~/telemind && git fetch origin && git pull origin main`
2. `docker compose -f docker-compose.prod.yml --env-file .env.production build backend`
3. `docker compose -f docker-compose.prod.yml --env-file .env.production run --rm backend npx prisma migrate deploy`
4. `docker compose -f docker-compose.prod.yml --env-file .env.production up -d backend`
5. Verify `curl -s http://127.0.0.1:3060/health` (`{"status":"ok"}`).

---

## 33. Application Rollback Procedure

1. Tag each working release before updating (`git tag v0.1.0-prod`).
2. If an update fails: `git checkout <previous-tag>` → `docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build backend`.
3. For DB schema rollbacks, restore the pre-migration DB snapshot/backup.

---

## 34. CI/CD Implementation Plan

- **Phase A:** Manual SSH deploy (Section 32).
- **Phase B/C:** GitHub Actions workflow on push to `main`:
  1. Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm test`, `pnpm build`.
  2. Build & push Docker image to **GitHub Container Registry (GHCR)** tagged with `${{ github.sha }}`.
  3. SSH into EC2 (`appleboy/ssh-action`), pull the new image, run `prisma migrate deploy`, and `docker compose up -d`.
  4. Verify `/health`; if unhealthy, re-up the previous image tag.

---

## 35. Future Frontend Integration Strategy

- **Recommended Hosting:** **Vercel** (Free Hobby / Pro) for Next.js, OR same EC2 behind Nginx if keeping everything on 1 server.
  - **Why Vercel + EC2 Backend (`api.yourdomain.com`) is best:** Zero extra RAM/CPU load on your 2 GB EC2 (no Next.js SSR build spikes alongside Chromium!), independent deployments, global CDN.
  - **Routing:** `https://yourdomain.com` (Vercel Frontend) + `https://api.yourdomain.com` (EC2 Nginx → NestJS Backend) with `CORS_ORIGIN=https://yourdomain.com`.

---

## 36. Future API Requirements

| Area | Method & Route | Purpose | Auth | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Health** | `GET /health` | DB healthcheck | Public | **Existing** |
| **Auth** | `POST /api/v1/auth/register`, `POST /login`, `GET /me` | User & org auth | Public / JWT | **Existing** |
| **Auth** | `POST /api/v1/auth/refresh`, `POST /logout` | Token refresh & revocation | Cookie / JWT | **Proposed (P2)** |
| **Knowledge** | `GET /documents`, `POST /notes`, `POST /documents/upload`, `POST /ask`, `DELETE /documents/:id` | RAG documents & Q&A | JWT | **Existing** |
| **Chat** | `GET/POST /api/v1/conversations`, `GET /conversations/:id/messages`, `POST /conversations/:id/stream` | ChatGPT-style history & SSE streaming | JWT | **Proposed (P2)** |
| **Integrations** | `GET /status`, `PUT/DELETE /telegram`, `POST/DELETE /whatsapp-demo`, `GET /whatsapp-demo/qr` | Manage workspace bots | JWT | **Existing** |
| **Multi-User WA** | `POST /api/v1/whatsapp/connect`, `GET /whatsapp/qr`, `DELETE /whatsapp` | Per-user isolated WhatsApp | JWT | **Proposed (P2)** |

---

## 37. Future Full-Stack Deployment Strategy

- Nginx on EC2 remains unchanged for the backend (`api.yourdomain.com`), only adding `CORS_ORIGIN=https://yourdomain.com` in `.env.production` and reloading `backend`.
- Frontend deploys independently to Vercel (`yourdomain.com`), or on the same EC2 via `127.0.0.1:3000` if self-hosting everything.

---

## 38. Architecture Diagrams

### 1. Current Local Backend Architecture
```mermaid
flowchart LR
  TG["Telegram Users"] <-->|"Polling (Telegraf)"| BE["NestJS Backend (:3060)"]
  WA["WhatsApp Users"] <-->|"whatsapp-web.js + Edge/Chromium"| BE
  BE --> PG["Local Docker pgvector (:5432)"]
  BE --> RD["Local Docker Redis (:6379)"]
  BE --> AI["Groq / Gemini APIs"]
```

### 2. Proposed AWS Backend-Only Architecture (Phase A)
```mermaid
flowchart LR
  Admin["Admin SSH (:22)"] --> EC2["EC2 Ubuntu 24.04 (t3.small)"]
  Clients["HTTPS Clients (:443)"] --> NGX["Host Nginx (TLS + Rate Limit)"]
  NGX -->|"127.0.0.1:3060"| BE["Docker: telemind-backend"]
  BE <-->|"Private Docker Net"| RD["Docker: telemind-redis"]
  BE --> VOL["Volume: whatsapp_auth"]
  BE --> DB["External PostgreSQL (pgvector)"]
  BE <-->|"Outbound HTTPS"| EXT["Telegram / WhatsApp / Groq / Gemini"]
```

### 3. Docker Networking Architecture
```mermaid
flowchart TB
  NGX["Host Nginx"] -->|"127.0.0.1:3060"| BE["backend:3060"]
  subgraph InternalNet["Docker Bridge: internal"]
    BE <-->|"redis:6379"| RD["redis:6379"]
  end
```

### 4. Nginx Reverse Proxy Request Flow
```mermaid
sequenceDiagram
  participant C as Client
  participant N as Nginx (:443)
  participant B as NestJS (127.0.0.1:3060)
  C->>N: HTTPS GET /api/v1/auth/me
  N->>N: Rate limit + TLS termination
  N->>B: HTTP + X-Forwarded-* headers
  B-->>N: 200 JSON
  N-->>C: HTTPS 200 JSON
```

### 5. AWS Security Group & Port Architecture
```mermaid
flowchart LR
  Trusted["Admin IP /32"] -->|":22 SSH"| SG["AWS Security Group"]
  Internet["0.0.0.0/0"] -->|":80, :443 HTTP/HTTPS"| SG
  SG --> EC2["EC2 Host"]
  Blocked["3060, 6379, 5432"] -.->|"Blocked externally"| SG
```

### 6. Telegram Message Processing Flow
```mermaid
sequenceDiagram
  participant U as Telegram User
  participant T as Telegram API
  participant B as TelegramService
  participant R as RagService / AiService
  U->>T: Send message
  B->>T: Long poll getUpdates
  T-->>B: Update payload
  B->>R: Search pgvector + Groq/Gemini
  R-->>B: Reply text
  B->>T: sendMessage
  T-->>U: Deliver reply
```

### 7. WhatsApp Terminal QR Authentication Flow
```mermaid
sequenceDiagram
  participant A as Admin (SSH)
  participant W as WhatsappService
  participant C as Chromium (LocalAuth)
  W->>C: Launch headless Chromium
  C-->>W: Emit qr event
  W-->>A: Print QR via qrcode-terminal
  A->>C: Scan QR with WhatsApp mobile app
  C-->>W: authenticated + ready
```

### 8. WhatsApp Session Persistence Flow
```mermaid
flowchart LR
  WA["WhatsappService"] -->|"./.wwebjs_auth"| VOL["Docker Volume: whatsapp_auth"]
  VOL -->|"Survives restart / rebuild / reboot"| EBS["EC2 EBS gp3 Disk"]
```

### 9. AI Response Generation Flow
```mermaid
flowchart LR
  Q["User Query"] --> V["Local 768-dim Vector"]
  V --> PG["pgvector Cosine Search"]
  PG --> P["System Prompt + Context"]
  P --> G["Groq (gpt-oss-120b)"]
  G -->|"On error"| GM["Gemini (gemini-3.5-flash)"]
  G --> FMT["formatForWhatsapp / Reply"]
```

### 10. Database and Redis Communication
```mermaid
flowchart LR
  BE["NestJS App"] -->|"Prisma ORM (TLS)"| DB["External PostgreSQL + pgvector"]
  BE -->|"BullMQ Producer/Worker"| RD["Redis 7 (AOF + noeviction)"]
```

### 11. Future Frontend and Backend Architecture (Phase B)
```mermaid
flowchart LR
  U["Browser Users"] -->|"HTTPS"| FE["Next.js Frontend (Vercel)"]
  FE -->|"HTTPS REST/SSE + CORS"| NGX["EC2 Nginx (:443)"]
  NGX --> BE["NestJS Backend (:3060)"]
```

### 12. Future User Authentication Flow
```mermaid
sequenceDiagram
  participant U as Next.js Client
  participant B as AuthController
  U->>B: POST /api/v1/auth/login
  B-->>U: Access Token (JSON) + Refresh Cookie (HttpOnly, Secure)
  U->>B: GET /api/v1/auth/me (Bearer Token)
  B-->>U: AuthenticatedUser + Organization
```

### 13. Future WhatsApp Frontend QR Authentication (Phase C)
```mermaid
sequenceDiagram
  participant U as Authenticated User
  participant B as Backend (Per-Org Client)
  U->>B: POST /api/v1/whatsapp/connect
  B-->>U: User-scoped QR Data URL (no-store)
  U->>U: Scan QR on phone
  U->>B: Poll/SSE status -> CONNECTED
```

### 14. Future Multi-User Integration Architecture (Phase C)
```mermaid
flowchart TB
  OrgA["Org A"] --> TGA["Bot A"]
  OrgA --> WAA["WA Cloud API / Isolated Session A"]
  OrgB["Org B"] --> TGB["Bot B"]
  OrgB --> WAB["WA Cloud API / Isolated Session B"]
```

### 15. GitHub Actions CI/CD Deployment Flow
```mermaid
flowchart LR
  GH["Push to main"] --> CI["Lint + Test + Build"]
  CI --> REG["Push Image to GHCR"]
  REG --> SSH["SSH to EC2"]
  SSH --> PULL["docker compose pull + migrate + up -d"]
```

### 16. Backup and Recovery Architecture
```mermaid
flowchart TB
  DB["PostgreSQL"] -->|"Daily Automated Snapshot"| BKP["Off-Server Backup"]
  WA["whatsapp_auth Volume"] -->|"Tarball Archive"| BKP
  ENV[".env.production + Keys"] -->|"Encrypted Vault"| BKP
```

---

## 39. Prioritized Implementation Checklist

### P0 — Critical Deployment Blockers
- [ ] **P0-01:** Add `docker-compose.prod.yml` with `backend` (bound to `127.0.0.1:3060:3060`), private `redis`, `whatsapp_auth` & `redis_data` volumes, and log rotation.
- [ ] **P0-02:** Reconcile Prisma migrations (`prisma migrate status` / baseline) and ensure `prisma migrate deploy` runs before app boot on fresh DBs.
- [ ] **P0-03:** Clean Git working tree (commit deleted `.wwebjs_auth_*`, `frontend/`, `docs/`), verify `.env` ignored, and push to private GitHub repo.
- [ ] **P0-04:** Provision `t3.small` (2 GB RAM) + 2 GB swap + 30 GB `gp3` on EC2 so Chromium + Node + Redis do not OOM.
- [ ] **P0-05:** Mount persistent Docker volume `whatsapp_auth:/app/.wwebjs_auth` with `telemind:1001` ownership.

### P1 — Required Before Public Production Access
- [ ] **P1-01:** Install host Nginx on Ubuntu, proxy `/health` & `/api/v1/` to `127.0.0.1:3060`, block `/admin/queues` externally, and configure Let's Encrypt HTTPS (`certbot`).
- [ ] **P1-02:** Add Nginx `limit_req_zone` + `@nestjs/throttler` rate limiting on `/api/v1/auth/` and AI endpoints.
- [ ] **P1-03:** Add `app.set('trust proxy', 1)` in `src/main.ts` and secure `/admin/queues` regardless of `NODE_ENV`.
- [ ] **P1-04:** Configure AWS Security Group (22 from Your IP only; 80/443 public; never 3060/6379/5432), UFW, and IMDSv2.
- [ ] **P1-05:** Cap `AiService.chatHistories` Map size/TTL to prevent long-term memory growth.
- [ ] **P1-06:** Set `TELEGRAM_BOT_TOKEN` in EC2 `.env.production` and stop local polling before EC2 startup.

### P2 — Required Before Frontend Integration
- [ ] **P2-01:** Add refresh tokens + `/auth/refresh` + `/auth/logout` in `AuthModule`.
- [ ] **P2-02:** Add `/api/v1/conversations` CRUD + SSE streaming endpoints for ChatGPT-style UI.
- [ ] **P2-03:** Refactor `WhatsappService` from single `WHATSAPP_DEMO` to per-organization sessions (or WhatsApp Cloud API) for multi-tenant isolation.
- [ ] **P2-04:** Configure `CORS_ORIGIN=https://yourdomain.com` for the Next.js frontend.

### P3 — Future Optimization and Scaling
- [ ] **P3-01:** Add Jest unit & e2e test suite (`AuthService`, `RagService`, `WhatsappService`).
- [ ] **P3-02:** Switch Telegram from polling to webhooks if scaling to multiple backend instances.
- [ ] **P3-03:** Set up GitHub Actions CI/CD with GHCR image builds and automated EC2 deploys.

---

## 40. Final Deployment Readiness Report

- **Backend Codebase:** Clean, compiles (`0` errors), lints (`0` errors), supports terminal WhatsApp QR and `.env` Telegram token.
- **Readiness Verdict:** **`CONDITIONALLY READY`** — ready for AWS EC2 deployment immediately after completing the **5 `P0` items** (`docker-compose.prod.yml`, Prisma migration reconciliation, Git cleanup/push, EC2 `t3.small` + swap provisioning, and persistent `whatsapp_auth` volume) and **6 `P1` items** (Nginx + HTTPS, rate limiting, `trust proxy`, Security Group/UFW/IMDSv2, `chatHistories` cap, `TELEGRAM_BOT_TOKEN`).
