# TeleMind — Step-by-Step AWS EC2 Pre-Deploy Guide

Step-by-step instructions to deploy the core **TeleMind** stack (`redis`, `backend`, `frontend`) on **AWS EC2 (Ubuntu 24.04 LTS)** with **Supabase PostgreSQL (`lqjziavkuiyznfzpwsbb`, Tokyo Session Pooler)**.

> Nginx reverse proxy, SSL, Jenkins CI/CD, and rate limiting can be added incrementally once the core containers are running.

---

## Step 1: Push `aws-deployment` Branch (Local Windows)

```bash
cd d:\TeleMind
git status
git add .
git commit -m "Prepare TeleMind Docker pre-deploy stack for AWS EC2"
git push -u origin aws-deployment
```

---

## Step 2: Launch EC2 Instance (AWS Console)

1. Launch an **Ubuntu Server 24.04 LTS** (`t3.medium` recommended, 25–30 GB `gp3` disk).
2. Security Group inbound rules (initial pre-Nginx stage):
   - `22` (SSH): **My IP** only
   - `3000` (Frontend) & `3060` (Backend): Your IP (or `0.0.0.0/0` temporarily for testing; close `3000`/`3060` once Nginx is placed on `80`/`443`)
   - Do **NOT** open `6379` (Redis).

---

## Step 3: Install Docker on EC2

```bash
ssh -i your-key.pem ubuntu@<EC2_PUBLIC_IP>
sudo apt-get update && sudo apt-get upgrade -y
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker
```

---

## Step 4: Clone Repo & Configure `.env.production`

```bash
git clone -b aws-deployment <YOUR_REPO_URL> ~/telemind
cd ~/telemind
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```

Set:
- `CORS_ORIGIN=http://<EC2_PUBLIC_IP>:3000`
- `NEXT_PUBLIC_API_URL=http://<EC2_PUBLIC_IP>:3060/api/v1`
- `DATABASE_URL` & `DIRECT_URL` with your actual password for `postgres.lqjziavkuiyznfzpwsbb` at `aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require`
- Strong `REDIS_PASSWORD`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY` (`openssl rand -hex 32`)
- `GEMINI_API_KEY` and `GROQ_API_KEY`

---

## Step 5: Build, Migrate & Start

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm --no-deps backend npx prisma migrate deploy
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

---

## Step 6: Verify

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl -i http://<EC2_PUBLIC_IP>:3060/api/v1/health
curl -I http://<EC2_PUBLIC_IP>:3000/
```

Once verified, you can layer **Nginx** (`80`/`443` -> `3000` and `/api/v1` -> `3060`, blocking `/admin/queues`), **Jenkins**, and rate limiting on top.
