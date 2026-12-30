# SupportDesk — Unified Live Chat, Email Ticketing & AI Support

A user-friendly, multi-website customer support platform unifying **live web chat** (with AI first-responder + automatic human handoff), **inbound/outbound email ticketing** (Resend first, Postmark-ready), and **full stats & reporting**.

## Monorepo Structure

- `apps/web` — Next.js (App Router, TypeScript, Tailwind CSS) agent inbox, API routes, and reporting UI
- `packages/db` — PostgreSQL schema, Drizzle ORM client, migrations, and seed script
- `packages/email` — Pluggable `EmailTransport` (`ResendTransport` + `PostmarkTransport`)

## Local Development (Windows / macOS / Linux)

### Prerequisites
- **Node.js 22+**
- **pnpm** (`corepack enable` in an admin terminal, or `npm install -g pnpm`)
- **Docker Desktop** (for local PostgreSQL & Redis)

### Setup Steps
1. Copy environment variables:
   - **Windows (PowerShell)**: `Copy-Item .env.example .env`
   - **macOS / Linux**: `cp .env.example .env`
2. Start PostgreSQL & Redis (ensure Docker Desktop is running):
   ```bash
   docker compose up -d
   ```
3. Install dependencies, push schema, and seed sample data:
   ```bash
   pnpm install
   pnpm db:push
   pnpm db:seed
   ```
4. Start the Next.js dev server:
   ```bash
   pnpm dev
   ```
   Open `http://localhost:3000`.
