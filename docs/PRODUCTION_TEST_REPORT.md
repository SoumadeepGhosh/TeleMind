# TeleMind — Production Test & Pre-Deployment Report

**Date:** 2026-11-30  
**Git Branch:** `aws-deployment`  
**Target Database:** Supabase PostgreSQL (`lqjziavkuiyznfzpwsbb`, Tokyo Session Pooler `aws-0-ap-northeast-1.pooler.supabase.com:5432`)  
**Decision:** **CONDITIONALLY READY** *(All mandatory local production checks passed; live Nginx/HTTPS, Telegram webhook/polling, and physical WhatsApp QR scan remain manual post-deployment checks on AWS EC2.)*

---

## 1. Supabase Connectivity Results
- **Host & Pooler:** `aws-0-ap-northeast-1.pooler.supabase.com:5432` (`postgres.lqjziavkuiyznfzpwsbb`, `sslmode=require`)
- **`SELECT 1` Query:** `[{"ok":1}]` — **PASS**
- **Extensions Verified:** `pg_trgm` (`1.6`), `uuid-ossp` (`1.1`), `vector` (`0.8.2`)
- **`uuid_generate_v4()` Check:** `true`

---

## 2. Prisma Migration Results
- **`prisma validate`:** Valid (`exit code 0`)
- **`prisma migrate deploy` (against `.env.production`):**
  - `20261117092847_superbase_migration` — Applied
  - `20261125000000_saas_workspaces` — Applied
  - `20261126000000_workspace_integrations` — Applied
- **`prisma migrate status`:** `3 migrations found in prisma/migrations` — `Database schema is up to date!`
- **Tables Created (16):** `_prisma_migrations`, `audit_logs`, `document_chunks`, `documents`, `integrations`, `knowledge_bases`, `memberships`, `organizations`, `telegram_chat_members`, `telegram_chats`, `telegram_messages`, `telegram_users`, `users`, `whatsapp_chats`, `whatsapp_messages`, `whatsapp_users`
- **Isolated DB Read/Write Test:** Created and verified `Organization` record (`CRUD_TEST_OK: true`), then deleted test record (`CRUD_CLEANUP_OK: true`).

---

## 3. Docker Build Results
Validated via:
```bash
docker compose -p telemind-prod --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose -p telemind-prod --env-file .env.production -f docker-compose.prod.yml build backend frontend
```
- **`telemind-prod-backend:latest`:** Built cleanly (`1.67GB`), `node:22-bookworm-slim`, `pnpm@12.15.0`, OpenSSL `3.0.22`, Debian `chromium 156.0.8078.108`, `tini` init, non-root `telemind` (`uid 1001`), no `.env*` or `.wwebjs_auth*` embedded.
- **`telemind-prod-frontend:latest`:** Built cleanly (`401MB`), Next.js `16.4.6` standalone output (`NEXT_OUTPUT_STANDALONE=true`), non-root `nextjs` (`uid 1001`).
  - *Note on `NEXT_PUBLIC_API_URL`*: Local testing used `http://localhost:3060/api/v1`; for AWS EC2 behind Nginx on the same domain, rebuild `frontend` with `--build-arg NEXT_PUBLIC_API_URL=/api/v1`.

---

## 4. Local Production Stack & Functional Test Results
Tested with isolated Compose project `telemind-prod` (`FRONTEND_PORT=3001` to avoid colliding with local dev `:3000`, `BACKEND_PORT=3060` on `127.0.0.1`):

| Check | Result | Evidence |
| --- | --- | --- |
| Redis container | **PASS** | `telemind-redis-prod` healthy (`redis:7-alpine`, `requirepass` + AOF) |
| Backend container | **PASS** | `telemind-backend-prod` healthy (`/api/v1/health` -> `200 OK`) |
| Frontend container | **PASS** | `telemind-frontend-prod` healthy (`/`, `/login`, `/dashboard` -> `200 OK`) |
| Health endpoint | **PASS** | `GET /api/v1/health` -> `{"status":"ok","database":"up","redis":"up"}` |
| Auth & protected routes | **PASS** | Unauthenticated `/auth/me` -> `401`; register/login/me -> `201`/`200` |
| CORS allowlist | **PASS** | Allowed `http://localhost:3000`; rejected `https://evil.example.com` |
| Knowledge note & AI RAG | **PASS** | `POST /knowledge/notes` -> `201` (`chunkCount: 1`); `POST /knowledge/ask` -> `201` (`sourcesCount: 1`) |
| Multi-tenant isolation | **PASS** | User B saw `0` docs from Org A (`bSeesA: false`) and `DELETE` returned `deleted: false` |
| WhatsApp Chromium init | **PASS** | Container logs confirmed `WhatsApp QR code updated for workspace scanning.` |
| Persistence across restart | **PASS** | Restarted `redis` + `backend`; post-restart `/api/v1/health` -> `200 OK` |

- **Observed non-blocking warning:** Gemini embedding API returned `404 Not Found` for `models/text-embedding-004` on `v1beta`; `AiService` automatically used its 768-dim local semantic vector fallback so RAG indexing and search completed cleanly.
- **Unverified external/manual items:** Physical WhatsApp QR scan, live Telegram bot polling/messages, WebSockets (not implemented in current codebase), and AWS Nginx + HTTPS domain routing.

---

## 5. Security Verification
- **Frontend `pnpm audit --prod`:** `0` vulnerabilities.
- **Backend `pnpm audit --prod`:** `57` transitive vulnerabilities (`3 low | 27 moderate | 27 high`, inside `@nestjs/platform-express` and `whatsapp-web.js`). Not auto-upgraded to avoid breaking major version changes.
- **Abuse/rate limiting note:** In-app `@nestjs/throttler` was removed per request for pre-deploy simplicity; configure `limit_req_zone` in **Nginx** when deploying to AWS EC2. Also block `/admin/queues` in Nginx unless protected by authentication/IP allowlist.
- **Container & Git isolation:** Redis is not published on host ports; `backend` and `frontend` bind `127.0.0.1` only; `.env` and `.env.production` are ignored by `.gitignore` and excluded from Docker images.

---

## 6. Actual Resource Usage (`docker stats --no-stream`)

| Container | CPU % | Memory Usage / Limit |
| --- | --- | --- |
| `telemind-redis-prod` | `8.97%` | `6.305 MiB / 320 MiB` |
| `telemind-backend-prod` | `2.30%` | `604.8 MiB / 1.5 GiB` |
| `telemind-frontend-prod` | `0.00%` | `43.22 MiB / 512 MiB` |
| **Total** | — | **~654.3 MiB** |

- **Recommended AWS EC2 Spec:** `t3.medium` (2 vCPU, 4 GB RAM, 30 GB `gp3` EBS) to give comfortable headroom for Chromium spikes, Nginx, and OS memory (`t3.small` 2 GB RAM is tight under Chromium load).
